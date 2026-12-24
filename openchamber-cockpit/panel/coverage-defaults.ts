import type { CoverageDraft, PreviousCoverage } from '../contracts.ts';
import { moveCalendarDate } from './coverage-calendar.ts';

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
        if (starts_at > now) return { ...draft, starts_now: false };
        const start = moveCalendarDate(coverageDay(now, draft.timezone), 'day', 1);
        const days = (Date.parse(draft.ends_on) - Date.parse(draft.starts_on)) / 86_400_000;
        return {
            ...draft,
            starts_on: start,
            ends_on: moveCalendarDate(start, 'day', days),
            starts_now: false,
        };
    }
    const earliest = now + 60_000;
    const localHour = new Intl.DateTimeFormat('en-US', {
        timeZone: machineZone,
        hour: 'numeric',
        hourCycle: 'h23',
    }).format(earliest);
    const start = moveCalendarDate(
        coverageDay(earliest, machineZone),
        'day',
        localHour < '09' ? 0 : 1,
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
