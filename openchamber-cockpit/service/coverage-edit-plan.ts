import { LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

interface ShiftTime {
    starts_at: number;
    ends_at: number;
}

interface SavedLauncher extends ShiftTime {
    effective_ends_at?: number;
    attempted_at: number | null;
    native_task_id: string | null;
}

export function planFutureLaunchers<Saved extends SavedLauncher>(
    stored: readonly Saved[],
    requested: readonly ShiftTime[],
    now: number,
) {
    if (requested.some(({ starts_at }) => starts_at <= now))
        throw new TaskBoardError('Edited launch times must be in the future.');
    const active = stored.find(
        ({ starts_at, ends_at, effective_ends_at, attempted_at }) =>
            attempted_at !== null && starts_at <= now && now < (effective_ends_at ?? ends_at),
    );
    if (
        active &&
        requested.some(({ starts_at }) => starts_at < (active.effective_ends_at ?? active.ends_at))
    )
        throw new TaskBoardError('New shifts must start after the current shift ends.', 409);
    if (
        stored.some(
            ({ attempted_at, native_task_id }) => attempted_at !== null && native_task_id === null,
        )
    )
        throw new TaskBoardError('Check unconfirmed launchers before editing coverage.', 409);

    const future = stored.filter(({ starts_at }) => starts_at > now);
    const existing = new Map(future.map((shift) => [shift.starts_at, shift]));
    const requestedStarts = new Set(requested.map(({ starts_at }) => starts_at));
    const movable = future
        .filter(
            ({ starts_at, native_task_id }) =>
                native_task_id !== null && !requestedStarts.has(starts_at),
        )
        .sort((a, b) => a.starts_at - b.starts_at);
    if (movable.some(({ starts_at }) => starts_at <= now + LAUNCHER_LEAD_TIME_MS))
        throw new TaskBoardError('An upcoming launcher is too close to its start to change.', 409);

    const shifts = [...requested]
        .sort((a, b) => a.starts_at - b.starts_at)
        .map((shift) => {
            const same = existing.get(shift.starts_at);
            if (same?.native_task_id) {
                if (
                    requested.some(
                        ({ starts_at }) => same.starts_at < starts_at && starts_at < same.ends_at,
                    )
                )
                    throw new TaskBoardError(
                        'A retained launcher could overlap another proposed shift.',
                        409,
                    );
                return { shift, prior: same, action: 'keep' as const };
            }
            if (shift.starts_at <= now + LAUNCHER_LEAD_TIME_MS)
                throw new TaskBoardError('Choose a new launch time more than 15 seconds away.');
            const prior = movable.shift();
            return prior
                ? { shift, prior, action: 'move' as const }
                : { shift, prior: same, action: 'arm' as const };
        });
    return { shifts, disable: movable };
}
