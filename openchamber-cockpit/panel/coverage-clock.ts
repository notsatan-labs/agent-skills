import type { CoverageDisplayWindow } from '../contracts.ts';

export function coverageHours(window: CoverageDisplayWindow) {
    if (window.mode === 'continuous') return '24/7';
    if (window.shifts.length !== 1) return '09:00–17:00';
    const [shift] = window.shifts;
    const clock = new Intl.DateTimeFormat('en-GB', {
        timeZone: shift.timezone ?? window.timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    });
    return `${clock.format(shift.starts_at)}–${clock.format(shift.planned_ends_at ?? shift.ends_at)}`;
}

function remainingTime(milliseconds: number) {
    const minutes = Math.ceil(milliseconds / 60_000);
    const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
    return `${hours}:${String(minutes % 60).padStart(2, '0')}`;
}

export function activeCoverageShift(window: CoverageDisplayWindow, now: number) {
    return window.shifts.find(({ starts_at, ends_at }) => starts_at <= now && now < ends_at);
}

export function coverageClock(window: CoverageDisplayWindow, now: number) {
    const active = activeCoverageShift(window, now);
    if (active) {
        const elapsed = (now - active.starts_at) / (active.ends_at - active.starts_at);
        return (active.mode ?? window.mode) === 'continuous'
            ? { elapsed, label: 'You’re', value: 'On-Call' }
            : { elapsed, label: '', value: remainingTime(active.ends_at - now) };
    }

    const previous = window.shifts.findLast(({ ends_at }) => ends_at <= now);
    const calendar = new Intl.DateTimeFormat('sv-SE', {
        timeZone: previous?.timezone ?? window.timezone,
    });
    const atCutoff = previous && calendar.format(previous.ends_at) === calendar.format(now);
    const elapsed = atCutoff ? 1 : 0;
    const next = window.shifts.find(({ starts_at }) => starts_at > now);
    return next
        ? { elapsed, label: 'On-call starts in', value: remainingTime(next.starts_at - now) }
        : { elapsed, label: '', value: 'Off shift' };
}
