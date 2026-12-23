import type { DatabaseSync } from 'node:sqlite';
import { LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

export function prepareBlockingCoverageShift(db: DatabaseSync) {
    return db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.effective_ends_at > ?
            AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL LIMIT 1
    `);
}

export function prepareCoverageCancellation(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const getWindow = db.prepare(`
        SELECT revision, effective_ends_at AS ends_at, cancellation_requested_at, cancelled_at,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit
        FROM coverage_effective_windows AS window
        WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
    const hasActiveOrImminentShift = prepareBlockingCoverageShift(db);
    const waitingForWindDown = db.prepare(`
        SELECT 1 FROM coverage_windows AS window
        JOIN coverage_shifts AS active ON active.id = window.wind_down_cancel_shift_id
        WHERE window.id = ? AND window.revision = ? AND window.cancelled_at IS NULL
            AND active.effective_ends_at > ?
    `);
    const request = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
    const claim = db.prepare(`
        UPDATE coverage_shifts SET disable_attempted_at = ?
        WHERE id = ? AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND disable_attempted_at IS NULL AND starts_at > ?
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancelled_at IS NULL
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
                    AND NOT EXISTS (SELECT 1 FROM coverage_shifts AS active
                        WHERE active.id = window.wind_down_cancel_shift_id AND active.effective_ends_at > ?)
            )
    `);
    const confirm = db.prepare(`
        UPDATE coverage_shifts
        SET disabled_at = max(?, coalesce(disable_attempted_at, 0)),
            missed_at = max(?, starts_at)
        WHERE window_id = ? AND window_revision = ? AND id = ?
            AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
            )
    `);
    const finish = db.prepare(`
        UPDATE coverage_windows AS window SET cancelled_at = max(?, cancellation_requested_at)
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NOT NULL
            AND cancelled_at IS NULL AND NOT EXISTS (
                SELECT 1 FROM coverage_shifts
                WHERE window_id = window.id AND window_revision = window.revision
                    AND starts_at > window.cancellation_requested_at
                    AND attempted_at IS NOT NULL AND disabled_at IS NULL AND missed_at IS NULL
            )
    `);
    const bump = db.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );
    return {
        cancellationAwaitingWindDown(id: string, revision: number) {
            return Boolean(waitingForWindDown.get(id, revision, now()));
        },
        reserveCancellation(id: string, revision: unknown) {
            if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1)
                throw new TaskBoardError('A coverage revision is required.');
            write(() => {
                const window = getWindow.get(id);
                if (!window) throw new TaskBoardError('Coverage window not found.', 404);
                if (window.revision !== revision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest window.',
                        409,
                    );
                if (window.cancelled_at !== null) return;
                if (window.has_edit)
                    throw new TaskBoardError(
                        'Check the pending edit before cancelling coverage.',
                        409,
                    );
                const stamp = now();
                if (waitingForWindDown.get(id, revision, stamp))
                    throw new TaskBoardError(
                        'Cancellation is waiting for wind-down or the scheduled cutoff.',
                        409,
                    );
                if (window.cancellation_requested_at === null) {
                    if ((window.ends_at as number) <= stamp)
                        throw new TaskBoardError('This coverage window has already ended.', 409);
                    if (
                        hasActiveOrImminentShift.get(
                            id,
                            revision,
                            stamp + LAUNCHER_LEAD_TIME_MS,
                            stamp,
                        )
                    )
                        throw new TaskBoardError(
                            'A shift is active or about to start. Check it before cancelling.',
                            409,
                        );
                    request.run(stamp, id, revision);
                    bump.run();
                }
                if (finish.run(stamp, id, revision).changes) bump.run();
            });
        },
        claimDisable(id: number, taskId: string) {
            return write(() => {
                const stamp = now();
                const claimed =
                    claim.run(stamp, id, taskId, stamp + LAUNCHER_LEAD_TIME_MS, stamp).changes ===
                    1;
                if (claimed) bump.run();
                return claimed;
            });
        },
        confirmCancellation(
            id: string,
            revision: number,
            shift: number,
            taskId: string,
            result: 'disabled' | 'missed',
        ) {
            write(() => {
                const stamp = now();
                const disabled = result === 'disabled' ? stamp : null;
                const missed = result === 'missed' ? stamp : null;
                if (confirm.run(disabled, missed, id, revision, shift, taskId).changes) bump.run();
                if (finish.run(stamp, id, revision).changes) bump.run();
            });
        },
    };
}
