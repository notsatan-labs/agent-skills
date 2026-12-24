import type { CoverageDraft } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;
const MONTHLY_REPEATS = 3;

export interface CoveragePlan extends Omit<CoverageDraft, 'starts_now'> {
    date_range: boolean;
    repeat: boolean;
    starts_at: number;
    ends_at: number;
}

export type CoverageWindows = Pick<
    CoveragePlan,
    | 'timezone'
    | 'repeat'
    | 'starts_on'
    | 'ends_on'
    | 'starts_at_time'
    | 'ends_at_time'
    | 'starts_at'
    | 'ends_at'
>;

interface CoverageShift {
    starts_at: number;
    ends_at: number;
}

export function coverageLauncherName(id: string, revision: number, occurrence: number) {
    return `On-Call launcher · ${id}:${revision}:${occurrence}`;
}

function coverageClock(timeZone: unknown) {
    if (
        typeof timeZone !== 'string' ||
        !timeZone ||
        timeZone.length > 100 ||
        /^[+-]/.test(timeZone)
    ) {
        throw new TaskBoardError('Choose a valid coverage timezone.');
    }
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone,
            calendar: 'iso8601',
            numberingSystem: 'latn',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        });
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        throw new TaskBoardError('Choose a valid coverage timezone.');
    }
}

function wallClock(clock: Intl.DateTimeFormat, instant: number) {
    const fields = Object.fromEntries(
        clock.formatToParts(instant).map(({ type, value }) => [type, value]),
    );
    return {
        day: `${fields.year.padStart(4, '0')}-${fields.month}-${fields.day}`,
        time: `${fields.hour}:${fields.minute}`,
    };
}

function minuteOnDay(clock: Intl.DateTimeFormat, day: unknown, time: unknown) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000')) {
        throw new TaskBoardError('Enter a coverage date as YYYY-MM-DD.');
    }
    if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        throw new TaskBoardError('Enter a coverage time as HH:MM.');
    }
    const local = Date.parse(`${day}T${time}:00Z`);
    if (!Number.isFinite(local) || new Date(local).toISOString().slice(0, 10) !== day) {
        throw new TaskBoardError('Choose a valid coverage date.');
    }
    // Compare offsets on each side of a transition and require an exact local-time match.
    const offsets = new Set(
        [local - DAY, local, local + DAY].map((instant) => {
            const wall = wallClock(clock, instant);
            return Date.parse(`${wall.day}T${wall.time}:00Z`) - instant;
        }),
    );
    const matches = [...offsets]
        .filter(Number.isFinite)
        .map((offset) => local - offset)
        .filter((instant) => {
            const wall = wallClock(clock, instant);
            return wall.day === day && wall.time === time;
        });
    if (matches.length !== 1) {
        throw new TaskBoardError(
            'This coverage time is skipped or repeated in the saved timezone.',
        );
    }
    return { day, time, instant: matches[0] };
}

export function* coverageWindows(plan: CoverageWindows, clock = coverageClock(plan.timezone)) {
    let cutoff = plan.repeat
        ? minuteOnDay(clock, plan.ends_on, plan.ends_at_time).instant
        : plan.ends_at;
    yield {
        starts_on: plan.starts_on,
        ends_on: plan.ends_on,
        starts_at: plan.starts_at,
        ends_at: cutoff,
    };
    if (!plan.repeat) return;

    const anchor = new Date(`${plan.starts_on}T00:00:00Z`);
    const duration = Date.parse(plan.ends_on) - anchor.getTime();
    for (let month = 1; month <= MONTHLY_REPEATS; month++) {
        const date = new Date(anchor);
        date.setUTCMonth(anchor.getUTCMonth() + month + 1, 0);
        date.setUTCDate(Math.min(anchor.getUTCDate(), date.getUTCDate()));
        const starts_on = date.toISOString().split('T')[0];
        const ends_on = new Date(date.getTime() + duration).toISOString().split('T')[0];
        const starts_at = minuteOnDay(clock, starts_on, plan.starts_at_time).instant;
        if (starts_at < cutoff) throw new TaskBoardError('Monthly coverage windows overlap.');
        cutoff = minuteOnDay(clock, ends_on, plan.ends_at_time).instant;
        yield { starts_on, ends_on, starts_at, ends_at: cutoff };
    }
}

export function* coverageShifts(plan: CoveragePlan): Generator<CoverageShift> {
    const clock = coverageClock(plan.timezone);
    for (const window of coverageWindows(plan, clock)) {
        if (plan.mode === 'continuous') {
            yield { starts_at: window.starts_at, ends_at: window.ends_at };
            continue;
        }
        let day = window.starts_on;
        while (true) {
            const start = Math.max(window.starts_at, minuteOnDay(clock, day, '09:00').instant);
            const end = Math.min(window.ends_at, minuteOnDay(clock, day, '17:00').instant);
            if (start < end) yield { starts_at: start, ends_at: end };
            if (day === window.ends_on) break;
            day = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
        }
    }
}

export function planCoverage(
    input: Record<string, unknown>,
    now: number,
    preserveMonthlyAnchor = false,
): CoveragePlan & { first_shift: CoverageShift } {
    if (input.mode !== 'business_hours' && input.mode !== 'continuous') {
        throw new TaskBoardError('Choose 24/7 or 09:00–17:00 coverage.');
    }
    if (input.starts_now !== undefined && typeof input.starts_now !== 'boolean') {
        throw new TaskBoardError('Start now must be true or false.');
    }
    if (input.date_range !== undefined && typeof input.date_range !== 'boolean') {
        throw new TaskBoardError('Choose Single day or Date range.');
    }
    if (input.repeat !== undefined && typeof input.repeat !== 'boolean') {
        throw new TaskBoardError('Choose whether coverage repeats monthly.');
    }
    const clock = coverageClock(input.timezone);
    const end = minuteOnDay(clock, input.ends_on, input.ends_at_time);
    const nextMinute = Math.ceil((now + MINUTE) / MINUTE) * MINUTE;
    const start = input.starts_now
        ? { ...wallClock(clock, nextMinute), instant: nextMinute }
        : minuteOnDay(clock, input.starts_on, input.starts_at_time);
    if (
        (!preserveMonthlyAnchor && start.instant <= now) ||
        start.instant >= end.instant ||
        start.day > end.day
    ) {
        throw new TaskBoardError('Coverage must start in the future and end after it starts.');
    }
    const plan: CoveragePlan = {
        mode: input.mode,
        timezone: clock.resolvedOptions().timeZone,
        date_range: input.date_range === true || start.day !== end.day,
        repeat: input.repeat === true,
        starts_on: start.day,
        ends_on: end.day,
        starts_at_time: start.time,
        ends_at_time: end.time,
        starts_at: start.instant,
        ends_at: end.instant,
    };
    if (plan.repeat) {
        for (const window of coverageWindows(plan, clock)) plan.ends_at = window.ends_at;
    }
    const first = coverageShifts(plan).next();
    if (first.done) throw new TaskBoardError('The window does not include an On-Call shift.');
    if (input.starts_now && first.value.starts_at !== start.instant) {
        throw new TaskBoardError('Start now needs to begin within the chosen On-Call hours.');
    }
    return { ...plan, first_shift: first.value };
}
