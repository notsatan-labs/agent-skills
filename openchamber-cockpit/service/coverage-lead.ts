import type { openTaskBoard } from './task-board.ts';
import { TaskBoardError } from './task-board-error.ts';

export type ScheduledLeadVerifier = (candidate: {
    taskId: string;
    sessionId: string;
    projectId: string;
    model: string;
    promptDigest: string;
    name: string;
    startsAt: number;
}) => Promise<boolean>;

export async function registerLead(
    board: ReturnType<typeof openTaskBoard>,
    shiftId: unknown,
    caller: string,
    verifyLead?: ScheduledLeadVerifier,
) {
    const shift = board.leadCandidate(shiftId, caller);
    let registeredAt = shift.registered_at;
    if (registeredAt === null) {
        const taskId = shift.native_task_id;
        if (!taskId) throw new TaskBoardError('The shift launcher is not confirmed.', 409);
        // Desktop 2.11.2 can replace lastSessionId on a manual run without updating lastScheduledFor.
        if (!verifyLead)
            throw new TaskBoardError(
                'Desktop cannot yet verify which chat belongs to this scheduled shift.',
                503,
            );
        const verified = await verifyLead({
            taskId,
            sessionId: caller,
            projectId: shift.project_id,
            model: shift.model,
            promptDigest: shift.prompt_digest,
            name: shift.launcher_name,
            startsAt: shift.starts_at,
        });
        if (!verified)
            throw new TaskBoardError(
                'Desktop has not confirmed this chat as the scheduled Lead.',
                409,
            );
        registeredAt = board.registerCoverageLead(shift.shift_id, taskId, caller);
    }
    return { shift_id: shift.shift_id, lead_session_id: caller, registered_at: registeredAt };
}
