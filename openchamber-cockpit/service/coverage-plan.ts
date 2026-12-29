import type { CoverageDraft } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;
export const MAX_COVERAGE_DAYS = 14;

export interface CoveragePlan extends Omit<CoverageDraft, 'starts_now'> {
    date_range: boolean;
    starts_at: number;
    ends_at: number;
}

export interface CoverageShiftWindow {
    starts_at: number;
    ends_at: number;
}

export function coverageLauncherName(id: string, occurrence: number) {
    return `On-Call launcher · ${id}:${occurrence}`;
}

export function timezoneFormatter(
    timeZone: unknown,
    message: string,
    includeTime = false,
): Intl.DateTimeFormat {
    if (
        typeof timeZone !== 'string' ||
        !timeZone ||
        timeZone.length > 100 ||
        /^[+-]/.test(timeZone)
    ) {
        throw new TaskBoardError(message);
    }
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone,
            calendar: 'iso8601',
            numberingSystem: 'latn',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            ...(includeTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
        });
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        throw new TaskBoardError(message);
    }
}

export function parseCalendarDate(value: unknown, formatMessage: string, validMessage: string) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
        throw new TaskBoardError(formatMessage);
    const parsed = Date.parse(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value)
        throw new TaskBoardError(validMessage);
    return value;
}

function coverageClock(timeZone: unknown) {
    return timezoneFormatter(timeZone, 'Choose a valid coverage timezone.', true);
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
    const validDay = parseCalendarDate(
        day,
        'Enter a coverage date as YYYY-MM-DD.',
        'Choose a valid coverage date.',
    );
    if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        throw new TaskBoardError('Enter a coverage time as HH:MM.');
    }
    const local = Date.parse(`${validDay}T${time}:00Z`);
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
            return wall.day === validDay && wall.time === time;
        });
    if (matches.length !== 1) {
        throw new TaskBoardError(
            'This coverage time is skipped or repeated in the saved timezone.',
        );
    }
    return { day: validDay, time, instant: matches[0] };
}

export function* coverageShifts(plan: CoveragePlan): Generator<CoverageShiftWindow> {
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
): CoveragePlan & { first_shift: CoverageShiftWindow } {
    if (input.mode !== 'business_hours' && input.mode !== 'continuous') {
        throw new TaskBoardError('Choose 24/7 or 09:00–17:00 coverage.');
    }
    if (input.starts_now !== undefined && typeof input.starts_now !== 'boolean') {
        throw new TaskBoardError('Start now must be true or false.');
    }
    if (typeof input.date_range !== 'boolean') {
        throw new TaskBoardError('Choose Single day or Date range.');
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
    if (!input.date_range && start.day !== end.day) {
        throw new TaskBoardError('Choose Date range for coverage across multiple dates.');
    }
    const spanDays = (Date.parse(end.day) - Date.parse(start.day)) / DAY + 1;
    if (spanDays > MAX_COVERAGE_DAYS) {
        throw new TaskBoardError(`Coverage windows can span at most ${MAX_COVERAGE_DAYS} days.`);
    }
    const plan: CoveragePlan = {
        mode: input.mode,
        timezone: clock.resolvedOptions().timeZone,
        date_range: input.date_range,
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
