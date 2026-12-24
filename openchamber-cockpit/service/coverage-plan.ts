import type { CoverageDraft } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;

export interface CoveragePlan extends Omit<CoverageDraft, 'starts_now'> {
    date_range: boolean;
    starts_at: number;
    ends_at: number;
}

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

export function* coverageShifts(plan: CoveragePlan): Generator<CoverageShift> {
    if (plan.mode === 'continuous') {
        yield { starts_at: plan.starts_at, ends_at: plan.ends_at };
        return;
    }
    const clock = coverageClock(plan.timezone);
    let day = plan.starts_on;
    while (true) {
        const start = Math.max(plan.starts_at, minuteOnDay(clock, day, '09:00').instant);
        const end = Math.min(plan.ends_at, minuteOnDay(clock, day, '17:00').instant);
        if (start < end) yield { starts_at: start, ends_at: end };
        if (day === plan.ends_on) return;
        day = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
    }
}

export function planCoverage(
    input: Record<string, unknown>,
    now: number,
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
    if (input.repeat !== undefined && input.repeat !== false) {
        throw new TaskBoardError('Repeating coverage is not available yet.');
    }
    const clock = coverageClock(input.timezone);
    const end = minuteOnDay(clock, input.ends_on, input.ends_at_time);
    const nextMinute = Math.ceil((now + MINUTE) / MINUTE) * MINUTE;
    const start = input.starts_now
        ? { ...wallClock(clock, nextMinute), instant: nextMinute }
        : minuteOnDay(clock, input.starts_on, input.starts_at_time);
    if (start.instant <= now || start.instant >= end.instant || start.day > end.day) {
        throw new TaskBoardError('Coverage must start in the future and end after it starts.');
    }
    const plan: CoveragePlan = {
        mode: input.mode,
        timezone: clock.resolvedOptions().timeZone,
        date_range: input.date_range === true || start.day !== end.day,
        starts_on: start.day,
        ends_on: end.day,
        starts_at_time: start.time,
        ends_at_time: end.time,
        starts_at: start.instant,
        ends_at: end.instant,
    };
    const first = coverageShifts(plan).next();
    if (first.done) throw new TaskBoardError('The window does not include an On-Call shift.');
    if (input.starts_now && first.value.starts_at !== start.instant) {
        throw new TaskBoardError('Start now needs to begin within the chosen On-Call hours.');
    }
    return { ...plan, first_shift: first.value };
}
