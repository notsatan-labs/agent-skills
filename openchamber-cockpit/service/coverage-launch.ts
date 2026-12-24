import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CoverageEditState } from '../contracts.ts';
import { requirePositiveInt } from './coverage-store.ts';
import {
    coverageLauncherTarget,
    disableCoverageLauncher,
    launcherPromptDigest,
    moveCoverageLauncher,
    NativeLauncherRejectedError,
    readCoverageLauncher,
    scheduleCoverageLauncher,
    sendWindDownPrompt,
} from './desktop-control.ts';
import { refreshPrompts, renderPrompts } from './prompt-rendering.ts';
import type { openTaskBoard } from './task-board.ts';
import { TaskBoardError } from './task-board-error.ts';

type Board = ReturnType<typeof openTaskBoard>;
type SavedCoverage = ReturnType<Board['getCoverage']>;

export type ScheduledLeadVerifier = (candidate: {
    taskId: string;
    sessionId: string;
    projectId: string;
    model: string;
    promptDigest: string;
    name: string;
    startsAt: number;
}) => Promise<boolean>;

function launcherFor(window: SavedCoverage, shift: SavedCoverage['shifts'][number]) {
    return {
        projectId: window.project_id,
        model: window.model,
        promptDigest: window.prompt_digest,
        name: shift.launcher_name,
        startsAt: shift.starts_at,
    };
}

async function configuredLauncher(directory: string) {
    let target: ReturnType<typeof coverageLauncherTarget>;
    try {
        const raw = await readFile(join(directory, 'coverage-launcher.json'), 'utf8');
        target = coverageLauncherTarget(JSON.parse(raw));
    } catch (error) {
        if (error instanceof TaskBoardError) throw error;
        throw new TaskBoardError('The native coverage launcher is not configured.', 503);
    }
    const marker = '{{COCKPIT_PROMPTS_DIR}}';
    if (target.prompt.includes(marker)) {
        const prepared = renderPrompts(directory);
        if (!prepared) throw new TaskBoardError('No On-Call prompt templates are configured.', 503);
        target = coverageLauncherTarget({
            ...target,
            prompt: target.prompt.replaceAll(marker, () => prepared.prompts_dir),
        });
    } else {
        refreshPrompts(directory);
    }
    return { ...target, promptDigest: launcherPromptDigest(target.prompt) };
}

async function matchingLauncher(directory: string, launcher: ReturnType<typeof launcherFor>) {
    const target = await configuredLauncher(directory);
    if (
        target.projectId !== launcher.projectId ||
        target.model !== launcher.model ||
        target.promptDigest !== launcher.promptDigest
    )
        throw new TaskBoardError(
            'The configured launcher changed after this coverage was reserved.',
            409,
        );
    return { ...launcher, prompt: target.prompt };
}

export function coverageSnapshot({ prompt_digest: _digest, ...window }: SavedCoverage) {
    return {
        ...window,
        can_schedule: window.cancellation_requested_at === null,
    };
}

export async function reserveCoverage(
    board: Board,
    directory: string,
    input: Record<string, unknown>,
) {
    if (typeof input.id !== 'string')
        throw new TaskBoardError('A valid coverage reservation ID is required.');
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
        target = await configuredLauncher(directory);
    }
    return coverageSnapshot(board.reserveCoverage(input.id, input, target));
}

export async function armCoverageShift(
    board: Board,
    directory: string,
    id: string,
    occurrence: number,
) {
    const window = board.getCoverage(id);
    const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
    if (!shift) throw new TaskBoardError('Coverage shift not found.', 404);
    if (!shift.native_task_id) {
        const launcher = launcherFor(window, shift);
        if (shift.attempted_at !== null) {
            const receipt = await readCoverageLauncher(
                directory,
                launcher,
                shift.acknowledged ? shift.acknowledged_task_id : undefined,
            );
            board.confirmCoverageLauncher(shift.id, receipt);
        } else {
            if (window.cancellation_requested_at !== null)
                throw new TaskBoardError('This coverage window is being cancelled.', 409);
            const target = await matchingLauncher(directory, launcher);
            try {
                const receipt = await scheduleCoverageLauncher(directory, target, {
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
                });
                board.confirmCoverageLauncher(shift.id, receipt);
            } catch (error) {
                if (error instanceof NativeLauncherRejectedError)
                    board.rejectCoverageLauncher(shift.id);
                throw error;
            }
        }
    }
    return coverageSnapshot(board.getCoverage(id));
}

export function coverageEditSnapshot(board: Board, id: string): CoverageEditState {
    const window = coverageSnapshot(board.getCoverage(id));
    const pending = board.getCoverageEdit(id);
    if (!pending) return { window, edit: null };
    const { actions, ...draft } = pending;
    return {
        window,
        edit: {
            ...draft,
            actions: actions.map(({ id: actionId, kind, attempted_at, confirmed_at }) => ({
                id: actionId,
                kind,
                attempted_at,
                confirmed_at,
            })),
        },
    };
}

function publishReadyEdit(board: Board, id: string, revision: number) {
    const draft = board.getCoverageEdit(id);
    if (
        draft?.revision === revision &&
        draft.actions.every(({ confirmed_at }) => confirmed_at !== null)
    )
        board.publishCoverageEdit(id, revision);
    return coverageEditSnapshot(board, id);
}

export function reserveCoverageEdit(board: Board, id: string, input: Record<string, unknown>) {
    const revision = board.reserveCoverageEdit(id, input.expected_revision, input);
    return publishReadyEdit(board, id, revision);
}

export async function applyCoverageEditAction(
    board: Board,
    directory: string,
    id: string,
    revision: number,
    actionId: number,
) {
    requirePositiveInt(revision, 'A coverage revision and edit action are required.');
    requirePositiveInt(actionId, 'A coverage revision and edit action are required.');
    const window = board.getCoverage(id);
    if (window.revision === revision) return coverageEditSnapshot(board, id);
    const edit = board.getCoverageEdit(id);
    if (!edit || edit.revision !== revision)
        throw new TaskBoardError('Coverage settings changed. Check the latest edit.', 409);
    const action = edit.actions.find(({ id }) => id === actionId);
    if (!action) throw new TaskBoardError('Coverage edit action not found.', 404);

    if (action.confirmed_at === null) {
        const claim =
            action.attempted_at === null
                ? () => {
                      if (!board.claimCoverageEditAction(id, revision, actionId))
                          throw new TaskBoardError(
                              'The native edit is already pending or too close to its start.',
                              409,
                          );
                  }
                : undefined;
        const previous =
            action.previous_shift_id === null
                ? null
                : board.getCoverageEditShift(id, action.previous_shift_id);
        const next =
            action.next_shift_id === null
                ? null
                : board.getCoverageEditShift(id, action.next_shift_id);
        if (action.kind === 'disable') {
            if (!previous?.native_task_id)
                throw new TaskBoardError('The edit has no confirmed launcher to disable.', 409);
            const result = await disableCoverageLauncher(
                directory,
                launcherFor(window, previous),
                previous.native_task_id,
                claim,
            );
            board.confirmCoverageEditDisable(
                id,
                revision,
                actionId,
                previous.native_task_id,
                result,
            );
        } else {
            if (!next) throw new TaskBoardError('The edit has no saved launch time.', 409);
            const launcher = launcherFor(window, next);
            let receipt: Awaited<ReturnType<typeof readCoverageLauncher>>;
            if (action.kind === 'move') {
                if (!previous?.native_task_id)
                    throw new TaskBoardError('The edit has no confirmed launcher to move.', 409);
                if (claim) refreshPrompts(directory);
                receipt = await moveCoverageLauncher(
                    directory,
                    launcherFor(window, previous),
                    previous.native_task_id,
                    next.starts_at,
                    claim,
                );
            } else if (claim) {
                try {
                    receipt = await scheduleCoverageLauncher(
                        directory,
                        await matchingLauncher(directory, launcher),
                        {
                            claim,
                            acknowledge: (taskId) =>
                                board.noteCoverageAcknowledgment(next.id, taskId),
                        },
                    );
                } catch (error) {
                    if (error instanceof NativeLauncherRejectedError)
                        board.rejectCoverageEditArm(id, revision, actionId);
                    throw error;
                }
            } else {
                receipt = await readCoverageLauncher(
                    directory,
                    launcher,
                    next.acknowledged ? next.acknowledged_task_id : undefined,
                );
            }
            board.confirmCoverageEditLauncher(id, revision, actionId, receipt);
        }
    }
    return publishReadyEdit(board, id, revision);
}

export function cancelCoverage(board: Board, id: string, expectedRevision: unknown) {
    board.reserveCancellation(id, expectedRevision);
    return coverageSnapshot(board.getCoverage(id));
}

export async function disableCoverageShift(
    board: Board,
    directory: string,
    id: string,
    occurrence: number,
) {
    const window = board.getCoverage(id);
    if (board.cancellationAwaitingWindDown(id, window.revision))
        throw new TaskBoardError(
            'Cancellation is waiting for wind-down or the scheduled cutoff.',
            409,
        );
    const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
    if (!shift) throw new TaskBoardError('Coverage shift not found.', 404);
    const requested = window.cancellation_requested_at;
    if (requested === null || shift.starts_at <= requested)
        throw new TaskBoardError('This shift is outside the requested cancellation.', 409);
    if (shift.attempted_at === null || shift.disabled_at !== null || shift.missed_at !== null)
        return coverageSnapshot(window);

    const launcher = launcherFor(window, shift);
    let taskId = shift.native_task_id;
    if (taskId === null) {
        const receipt = await readCoverageLauncher(
            directory,
            launcher,
            shift.acknowledged ? shift.acknowledged_task_id : undefined,
        );
        board.confirmCoverageLauncher(shift.id, receipt);
        taskId = receipt.taskId;
    }
    const storedTaskId = taskId;
    const result = await disableCoverageLauncher(
        directory,
        launcher,
        storedTaskId,
        shift.disable_attempted_at === null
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
    return coverageSnapshot(board.getCoverage(id));
}

export async function endCoverageShift(
    board: Board,
    directory: string,
    window: string,
    shift: number,
    revision: unknown,
    cancelWindow = false,
) {
    const request = board.reserveWindDown(window, shift, revision, cancelWindow);
    if (!request.send) return request.receipt;
    const { requestedAt, ...target } = request.send;
    const delivery = await sendWindDownPrompt(directory, target, () => {
        board.assertWindDownActive(window, shift, requestedAt);
    });
    return board.finishWindDown(window, shift, requestedAt, delivery);
}

export async function registerLead(
    board: Board,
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
