import type { DatabaseSync } from 'node:sqlite';
import { TaskBoardError } from './task-board-error.ts';

interface LeadTarget {
    shift_id: number;
    lead_session_id: string | null;
    registered_at: number | null;
    native_task_id: string | null;
    active: 0 | 1;
    starts_at: number;
    launcher_name: string;
    project_id: string;
    model: string;
    prompt_digest: string;
}

export function prepareCoverageLeads(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const target = db.prepare(`
        SELECT shift.id AS shift_id, shift.lead_session_id, shift.lead_registered_at AS registered_at,
            shift.native_task_id, shift.starts_at, shift.launcher_name,
            original.project_id, original.model, original.prompt_digest,
            (shift.starts_at <= $now AND $now < shift.effective_ends_at AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL AND EXISTS (
                    SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_windows AS window
                        ON window.id = membership.window_id AND window.revision = membership.window_revision
                    WHERE membership.shift_id = shift.id AND window.superseded_at IS NULL
                        AND window.staged_at IS NULL AND window.cancellation_requested_at IS NULL
                )) AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE shift.id = $id
    `);
    const otherShift = db.prepare(
        'SELECT 1 FROM coverage_shifts WHERE lead_session_id = ? LIMIT 1',
    );
    const save = db.prepare(
        'UPDATE coverage_shifts SET lead_session_id = ?, lead_registered_at = ? WHERE id = ?',
    );
    const bump = db.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );

    function leadCandidate(shiftId: unknown, caller: string, stamp = now()) {
        if (typeof shiftId !== 'number' || !Number.isSafeInteger(shiftId) || shiftId < 1)
            throw new TaskBoardError('A valid coverage shift ID is required.');
        const row = target.get({ now: stamp, id: shiftId }) as unknown as LeadTarget | undefined;
        if (!row) throw new TaskBoardError('Coverage shift not found.', 404);
        if (row.lead_session_id !== null && row.lead_session_id !== caller)
            throw new TaskBoardError('This shift already has a registered Lead.', 409);
        if (row.lead_session_id === null && (!row.active || !row.native_task_id))
            throw new TaskBoardError(
                'Only an active shift with a confirmed launcher can register a Lead.',
                409,
            );
        return row;
    }

    return {
        leadCandidate,
        registerCoverageLead(shiftId: number, taskId: string, sessionId: string) {
            return write(() => {
                const stamp = now();
                const current = leadCandidate(shiftId, sessionId, stamp);
                if (current.lead_session_id === sessionId) return current.registered_at;
                if (current.native_task_id !== taskId || otherShift.get(sessionId))
                    throw new TaskBoardError(
                        'This chat does not match the shift’s verified Lead.',
                        409,
                    );
                save.run(sessionId, stamp, shiftId);
                bump.run();
                return stamp;
            });
        },
    };
}
