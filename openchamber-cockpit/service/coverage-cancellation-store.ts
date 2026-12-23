import type { DatabaseSync } from 'node:sqlite';
import { LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

export function prepareCoverageCancellation(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const getWindow = db.prepare(`
        SELECT revision, ends_at, cancellation_requested_at, cancelled_at
        FROM coverage_windows WHERE id = ? ORDER BY revision DESC LIMIT 1
    `);
    const hasActiveOrImminentShift = db.prepare(`
        SELECT 1 FROM coverage_shifts
        WHERE window_id = ? AND window_revision = ? AND starts_at <= ? AND ends_at > ?
            AND attempted_at IS NOT NULL AND disabled_at IS NULL AND missed_at IS NULL LIMIT 1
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
                const stamp = now();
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
                    claim.run(stamp, id, taskId, stamp + LAUNCHER_LEAD_TIME_MS).changes === 1;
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
