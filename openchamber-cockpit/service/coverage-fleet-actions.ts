import type { openTaskBoard } from './task-board.ts';
import { TaskBoardError } from './task-board-error.ts';

export function applyFleetAction(
    board: ReturnType<typeof openTaskBoard>,
    action: string,
    caller: string,
    input: Record<string, unknown>,
) {
    const {
        shift_id,
        worker_id,
        worker_session_id,
        title,
        summary,
        status,
        automation_id,
        label,
        detail,
    } = input;
    switch (action) {
        case 'reset':
            return { shift_id: board.resetFleetCards(caller, shift_id) };
        case 'register-worker':
            return {
                worker_id: board.registerFleetWorker(caller, worker_session_id, title, shift_id),
            };
        case 'update-worker':
            return {
                worker_id: board.updateFleetWorker(caller, worker_id, { title, summary, status }),
            };
        case 'remove-worker':
            return { worker_id: board.removeFleetWorker(caller, worker_id) };
        case 'register-automation':
            return {
                automation_id: board.registerFleetAutomation(
                    caller,
                    worker_id,
                    automation_id,
                    label,
                ),
            };
        case 'report-automation':
            return {
                automation_id: board.reportFleetAutomation(
                    caller,
                    worker_id,
                    automation_id,
                    status,
                    detail,
                ),
            };
        default:
            throw new TaskBoardError('Route not found.', 404);
    }
}
