import type { CoverageDraft, PreviousCoverage } from '../contracts.ts';
import { moveCalendarDate } from './coverage-calendar.ts';

const DAY = 86_400_000;
const MAX_SPAN_OFFSET = 13; // 14 inclusive calendar days

export function coverageDay(now: number, timeZone: string) {
    return new Intl.DateTimeFormat('sv-SE', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
}

export function newCoverageDraft(
    now: number,
    machineZone: string,
    previous: PreviousCoverage | null,
): CoverageDraft {
    if (previous) {
        const { starts_at, ...draft } = previous;
        const days = Math.min(
            MAX_SPAN_OFFSET,
            Math.max(0, (Date.parse(draft.ends_on) - Date.parse(draft.starts_on)) / DAY),
        );
        if (starts_at > now) {
            return {
                ...draft,
                ends_on: moveCalendarDate(draft.starts_on, 'day', days),
                starts_now: false,
            };
        }
        // Shift expired window to the next occurrence of its starting weekday.
        const tomorrow = moveCalendarDate(coverageDay(now, draft.timezone), 'day', 1);
        const targetWeekday = new Date(Date.parse(draft.starts_on)).getUTCDay();
        const tomorrowWeekday = new Date(Date.parse(tomorrow)).getUTCDay();
        const offset = (targetWeekday - tomorrowWeekday + 7) % 7;
        const start = moveCalendarDate(tomorrow, 'day', offset);
        return {
            ...draft,
            starts_on: start,
            ends_on: moveCalendarDate(start, 'day', days),
            starts_now: false,
        };
    }
    const earliest = now + 60_000;
    const localHour = Number(
        new Intl.DateTimeFormat('en-US', {
            timeZone: machineZone,
            hour: 'numeric',
            hourCycle: 'h23',
        }).format(earliest),
    );
    const start = moveCalendarDate(
        coverageDay(earliest, machineZone),
        'day',
        localHour < 9 ? 0 : 1,
    );
    return {
        date_range: true,
        mode: 'business_hours',
        timezone: machineZone,
        starts_on: start,
        starts_at_time: '09:00',
        ends_on: start,
        ends_at_time: '17:00',
        starts_now: false,
    };
}
