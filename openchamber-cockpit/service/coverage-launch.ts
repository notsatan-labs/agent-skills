import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
    CHATS_DESTINATION,
    coverageLauncherTarget,
    disableCoverageLauncher,
    launcherPromptDigest,
    NativeLauncherRejectedError,
    readCoverageLauncher,
    scheduleCoverageLauncher,
} from './desktop-control.ts';
import type { openTaskBoard } from './task-board.ts';
import { TaskBoardError } from './task-board-error.ts';

type Board = ReturnType<typeof openTaskBoard>;
type SavedCoverage = ReturnType<Board['getCoverage']>;

function launcherFor(window: SavedCoverage, shift: SavedCoverage['shifts'][number]) {
    return {
        projectId: window.project_id,
        model: window.model,
        promptDigest: window.prompt_digest,
        name: `On-Call launcher · ${window.id}:${window.revision}:${shift.occurrence}`,
        startsAt: shift.starts_at,
    };
}

function requireMachineOnlyWrites(allowed: boolean) {
    if (!allowed)
        throw new TaskBoardError(
            'Desktop cannot yet guarantee that these schedules stay on this machine.',
            503,
        );
}

async function configuredLauncher(directory: string) {
    try {
        const raw = await readFile(join(directory, 'coverage-launcher.json'), 'utf8');
        const target = coverageLauncherTarget(JSON.parse(raw));
        return { ...target, promptDigest: launcherPromptDigest(target.prompt) };
    } catch (error) {
        if (error instanceof TaskBoardError) throw error;
        throw new TaskBoardError('The native coverage launcher is not configured.', 503);
    }
}

export function coverageSnapshot(
    { prompt_digest: _digest, ...window }: ReturnType<Board['getCoverage']>,
    allowWrites: boolean,
) {
    return {
        ...window,
        can_schedule:
            allowWrites &&
            window.project_id === CHATS_DESTINATION &&
            window.cancellation_requested_at === null,
    };
}

export async function reserveCoverage(
    board: Board,
    directory: string,
    input: Record<string, unknown>,
    allowWrites: boolean,
) {
    if (typeof input.id !== 'string')
        throw new TaskBoardError('A valid coverage reservation ID is required.');
    if (input.repeat !== undefined && input.repeat !== false)
        throw new TaskBoardError('Repeating coverage is not available yet.');
    let target: Parameters<Board['reserveCoverage']>[2];
    try {
        const saved = board.getCoverage(input.id);
        target = {
            projectId: saved.project_id,
            model: saved.model,
            promptDigest: saved.prompt_digest,
        };
    } catch (error) {
        if (!(error instanceof TaskBoardError) || error.status !== 404) throw error;
        requireMachineOnlyWrites(allowWrites);
        target = await configuredLauncher(directory);
    }
    return coverageSnapshot(board.reserveCoverage(input.id, input, target), allowWrites);
}

export async function armCoverageShift(
    board: Board,
    directory: string,
    instanceId: string,
    id: string,
    occurrence: number,
    allowWrites: boolean,
) {
    const window = board.getCoverage(id);
    const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
    if (!shift) throw new TaskBoardError('Coverage shift not found.', 404);
    if (!shift.native_task_id) {
        const launcher = launcherFor(window, shift);
        if (shift.attempted_at !== null) {
            const receipt = await readCoverageLauncher(
                directory,
                instanceId,
                launcher,
                shift.acknowledged ? shift.acknowledged_task_id : undefined,
            );
            board.confirmCoverageLauncher(shift.id, receipt);
        } else {
            requireMachineOnlyWrites(allowWrites);
            if (window.cancellation_requested_at !== null)
                throw new TaskBoardError('This coverage window is being cancelled.', 409);
            const target = await configuredLauncher(directory);
            if (
                target.projectId !== launcher.projectId ||
                target.model !== launcher.model ||
                target.promptDigest !== launcher.promptDigest
            ) {
                throw new TaskBoardError(
                    'The configured launcher changed after this coverage was reserved.',
                    409,
                );
            }
            try {
                const receipt = await scheduleCoverageLauncher(
                    directory,
                    instanceId,
                    { ...launcher, prompt: target.prompt },
                    {
                        claim() {
                            if (!board.claimCoverageLauncher(shift.id))
                                throw new TaskBoardError(
                                    'This native launcher is already being confirmed.',
                                    409,
                                );
                        },
                        acknowledge(taskId) {
                            board.noteCoverageAcknowledgment(shift.id, taskId);
                        },
                    },
                );
                board.confirmCoverageLauncher(shift.id, receipt);
            } catch (error) {
                if (error instanceof NativeLauncherRejectedError)
                    board.rejectCoverageLauncher(shift.id);
                throw error;
            }
        }
    }
    return coverageSnapshot(board.getCoverage(id), allowWrites);
}

export function cancelCoverage(
    board: Board,
    id: string,
    expectedRevision: unknown,
    allowWrites: boolean,
) {
    if (board.getCoverage(id).cancellation_requested_at === null)
        requireMachineOnlyWrites(allowWrites);
    board.reserveCancellation(id, expectedRevision);
    return coverageSnapshot(board.getCoverage(id), allowWrites);
}

export async function disableCoverageShift(
    board: Board,
    directory: string,
    instanceId: string,
    id: string,
    occurrence: number,
    allowWrites: boolean,
) {
    const window = board.getCoverage(id);
    const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
    if (!shift) throw new TaskBoardError('Coverage shift not found.', 404);
    const requested = window.cancellation_requested_at;
    if (requested === null || shift.starts_at <= requested)
        throw new TaskBoardError('This shift is outside the requested cancellation.', 409);
    if (shift.attempted_at === null || shift.disabled_at !== null || shift.missed_at !== null)
        return coverageSnapshot(window, allowWrites);

    const launcher = launcherFor(window, shift);
    let taskId = shift.native_task_id;
    if (taskId === null) {
        const receipt = await readCoverageLauncher(
            directory,
            instanceId,
            launcher,
            shift.acknowledged ? shift.acknowledged_task_id : undefined,
        );
        board.confirmCoverageLauncher(shift.id, receipt);
        taskId = receipt.taskId;
    }
    const storedTaskId = taskId;
    const result = await disableCoverageLauncher(
        directory,
        instanceId,
        launcher,
        storedTaskId,
        allowWrites && shift.disable_attempted_at === null
            ? () => {
                  if (!board.claimDisable(shift.id, storedTaskId))
                      throw new TaskBoardError(
                          'The launcher is being disabled or is too close to its start.',
                          409,
                      );
              }
            : undefined,
    );
    board.confirmCancellation(id, window.revision, shift.id, storedTaskId, result);
    return coverageSnapshot(board.getCoverage(id), allowWrites);
}
