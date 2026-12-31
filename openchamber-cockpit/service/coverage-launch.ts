import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { coverageLauncherName, coverageShifts, planCoverage } from './coverage-plan.ts';
import { planFutureLaunchers, requirePositiveInt } from './coverage-store.ts';
import {
    coverageLauncherTarget,
    createCoverageLauncher,
    createWindDownTask,
    deleteCoverageLauncher,
    disableSessionSchedules,
    launcherPromptDigest,
    moveCoverageLauncher,
    readLauncherSessionId,
    sendWindDownPrompt,
    validateLauncherStart,
} from './desktop-control.ts';
import { refreshPrompts, renderPrompts } from './prompt-rendering.ts';
import type { openTaskBoard } from './task-board.ts';
import { TaskBoardError } from './task-board-error.ts';

type Board = ReturnType<typeof openTaskBoard>;

export const WIND_DOWN_GRACE_MS = 5 * 60_000;
export const COMPLETE_SETTLE_MS = 10_000;

export interface SessionControl {
    stop: (sessionId: string) => Promise<unknown>;
}

let coverageQueue: Promise<unknown> = Promise.resolve();

function serialized<T>(operation: () => Promise<T>): Promise<T> {
    const run = coverageQueue.then(operation, operation);
    coverageQueue = run.then(
        () => undefined,
        () => undefined,
    );
    return run;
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

export function createCoverage(board: Board, directory: string, input: Record<string, unknown>) {
    return serialized(async () => {
        const id = input.id === undefined ? randomUUID() : input.id;
        if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
            throw new TaskBoardError('A valid coverage reservation ID is required.');
        const plan = planCoverage(input, Date.now());
        const shifts = [...coverageShifts(plan)];
        board.assertNoCoverageOverlap(id, shifts);
        const target = await configuredLauncher(directory);

        const created: {
            occurrence: number;
            starts_at: number;
            ends_at: number;
            launcher_name: string;
            native_task_id: string;
        }[] = [];
        try {
            for (const [index, shift] of shifts.entries()) {
                const occurrence = index + 1;
                const name = coverageLauncherName(id, occurrence);
                const taskId = await createCoverageLauncher(directory, {
                    ...target,
                    name,
                    startsAt: shift.starts_at,
                });
                created.push({
                    occurrence,
                    starts_at: shift.starts_at,
                    ends_at: shift.ends_at,
                    launcher_name: name,
                    native_task_id: taskId,
                });
            }
            return board.saveCoverageWindow(id, plan, target, created);
        } catch (error) {
            let cleanupFailed = false;
            for (const entry of created) {
                try {
                    await deleteCoverageLauncher(directory, target.projectId, entry.native_task_id);
                } catch {
                    cleanupFailed = true;
                }
            }
            if (cleanupFailed) {
                throw new TaskBoardError(
                    'Coverage was only partially scheduled and cleanup failed. Check OpenChamber Scheduled tasks.',
                    503,
                );
            }
            throw error;
        }
    });
}

export function editCoverage(
    board: Board,
    directory: string,
    id: string,
    input: Record<string, unknown>,
) {
    return serialized(async () => {
        const expectedRevision = requirePositiveInt(
            input.expected_revision,
            'A coverage revision is required.',
        );
        if (input.starts_now === true)
            throw new TaskBoardError('Choose a scheduled start when editing coverage.');
        const saved = board.getCoverage(id);
        if (saved.cancelled_at !== null)
            throw new TaskBoardError('This coverage window is no longer editable.', 409);
        if (saved.revision !== expectedRevision)
            throw new TaskBoardError('Coverage settings changed. Refresh and try again.', 409);

        const now = Date.now();
        const plan = planCoverage(input, now);
        const requested = [...coverageShifts(plan)];
        board.assertNoCoverageOverlap(id, requested);
        const diff = planFutureLaunchers(saved.shifts, requested, now);
        const target = diff.create.length > 0 ? await configuredLauncher(directory) : undefined;
        if (diff.move.length > 0 && !target) refreshPrompts(directory);

        // Delete removed tasks first so moved/new tasks never overlap them in Desktop.
        const removed: number[] = [];
        try {
            for (const shift of diff.remove) {
                if (shift.native_task_id)
                    await deleteCoverageLauncher(directory, saved.project_id, shift.native_task_id);
                removed.push(shift.id);
            }
            const moved: { id: number; starts_at: number; ends_at: number }[] = [];
            for (const item of diff.move) {
                if (!item.shift.native_task_id) continue;
                validateLauncherStart(item.shift.starts_at);
                await moveCoverageLauncher(
                    directory,
                    saved.project_id,
                    item.shift.native_task_id,
                    item.starts_at,
                );
                moved.push({ id: item.shift.id, starts_at: item.starts_at, ends_at: item.ends_at });
            }
            const created: {
                occurrence: number;
                starts_at: number;
                ends_at: number;
                launcher_name: string;
                native_task_id: string;
            }[] = [];
            let nextOccurrence = board.nextCoverageOccurrence(id);
            for (const shift of diff.create) {
                if (!target) break;
                const occurrence = nextOccurrence++;
                const name = coverageLauncherName(id, occurrence);
                const taskId = await createCoverageLauncher(directory, {
                    ...target,
                    name,
                    startsAt: shift.starts_at,
                });
                created.push({
                    occurrence,
                    starts_at: shift.starts_at,
                    ends_at: shift.ends_at,
                    launcher_name: name,
                    native_task_id: taskId,
                });
            }
            return board.commitCoverageEdit(id, expectedRevision, plan, {
                kept: diff.keep.map(({ shift, ends_at }) => ({ id: shift.id, ends_at })),
                moved,
                removed,
                created,
            });
        } catch (error) {
            if (removed.length > 0) board.markShiftsDisabled(id, removed);
            throw error;
        }
    });
}

export function endCoverageShift(
    board: Board,
    directory: string,
    windowId: string,
    shiftId: unknown,
) {
    return serialized(async () => {
        const result = board.endActiveShift(windowId, shiftId);
        if (result.changed && result.lead_session_id) {
            await sendWindDownPrompt(directory, {
                sessionId: result.lead_session_id,
                projectId: result.project_id,
            });
            if (result.wind_down_task_id) {
                await deleteCoverageLauncher(
                    directory,
                    result.project_id,
                    result.wind_down_task_id,
                ).catch(() => {});
            }
        }
        return result.reservation;
    });
}

export function cancelCoverageWindow(
    board: Board,
    directory: string,
    id: string,
    expectedRevision: unknown,
) {
    return serialized(async () => {
        const revision = requirePositiveInt(expectedRevision, 'A coverage revision is required.');
        const saved = board.getCoverage(id);
        if (saved.cancelled_at !== null) return board.coverageReservation(id);
        if (saved.revision !== revision)
            throw new TaskBoardError('Coverage settings changed. Refresh and try again.', 409);

        const now = Date.now();
        const active = saved.shifts.find(
            (shift) =>
                shift.disabled_at === null &&
                shift.ended_at === null &&
                shift.starts_at <= now &&
                now < shift.ends_at,
        );
        if (active) {
            const ended = board.endActiveShift(id, active.id);
            if (ended.changed && ended.lead_session_id) {
                await sendWindDownPrompt(directory, {
                    sessionId: ended.lead_session_id,
                    projectId: saved.project_id,
                });
                if (ended.wind_down_task_id) {
                    await deleteCoverageLauncher(
                        directory,
                        saved.project_id,
                        ended.wind_down_task_id,
                    ).catch(() => {});
                }
            }
        }
        const future = saved.shifts.filter(
            (shift) => shift.disabled_at === null && shift.starts_at > now,
        );
        const disabledIds: number[] = [];
        try {
            for (const shift of future) {
                if (shift.native_task_id) {
                    await deleteCoverageLauncher(directory, saved.project_id, shift.native_task_id);
                }
                disabledIds.push(shift.id);
            }
        } catch (error) {
            if (disabledIds.length > 0) board.markShiftsDisabled(id, disabledIds);
            throw error;
        }
        return board.commitCoverageCancellation(id, revision, disabledIds);
    });
}

export async function registerLead(
    board: Board,
    directory: string,
    shiftId: unknown,
    caller: string,
    sessionControl?: SessionControl,
) {
    const shift = board.leadCandidate(shiftId, caller);
    let registeredAt = shift.registered_at;
    if (registeredAt === null) {
        const taskId = shift.native_task_id;
        if (!taskId) throw new TaskBoardError('The shift launcher is not confirmed.', 409);

        registeredAt = board.registerCoverageLead(shift.shift_id, taskId, caller);

        // Next-shift handoff: if an earlier shift's Lead was never wound down, wind it down now.
        for (const stale of board.staleActiveLeads(shift.shift_id, shift.starts_at)) {
            if (board.markStaleShiftWindDown(stale.shift_id)) {
                await sendWindDownPrompt(directory, {
                    sessionId: stale.lead_session_id,
                    projectId: stale.project_id,
                });
                if (stale.wind_down_task_id) {
                    await deleteCoverageLauncher(
                        directory,
                        stale.project_id,
                        stale.wind_down_task_id,
                    ).catch(() => {});
                }
            }
        }

        // Stop the one-off Spawner chat if it is distinct from the registering Lead.
        const spawnerId = await readLauncherSessionId(directory, shift.project_id, taskId);
        if (spawnerId && spawnerId !== caller) {
            await sessionControl?.stop(spawnerId).catch(() => {});
        }

        // Schedule end-of-shift wind-down targeting this Lead's chat.
        const windDownTaskId = await createWindDownTask(directory, {
            projectId: shift.project_id,
            targetSessionId: caller,
            name: `On-Call wind-down · ${shift.shift_id}`,
            endsAt: shift.ends_at,
        });
        if (windDownTaskId && !board.saveWindDownTaskId(shift.shift_id, windDownTaskId)) {
            await deleteCoverageLauncher(directory, shift.project_id, windDownTaskId).catch(
                () => {},
            );
        }
    }
    return { shift_id: shift.shift_id, lead_session_id: caller, registered_at: registeredAt };
}

export async function completeLeadWindDown(board: Board, directory: string, caller: string) {
    const completed = board.completeWindDown(caller);
    if (completed.wind_down_task_id) {
        await deleteCoverageLauncher(
            directory,
            completed.project_id,
            completed.wind_down_task_id,
        ).catch(() => {});
    }
    return {
        shift_id: completed.shift_id,
        completed_at: completed.completed_at,
        message: 'Wind-down recorded. End your turn now.',
    };
}

export async function removeWorkerAndStop(
    board: Board,
    directory: string | undefined,
    sessionControl: SessionControl | undefined,
    caller: string,
    workerId: unknown,
) {
    const removed = board.removeFleetWorker(caller, workerId);
    const [stopped] = await Promise.all([
        sessionControl
            ? sessionControl
                  .stop(removed.worker_session_id)
                  .then(
                      (result) =>
                          !(
                              result &&
                              typeof result === 'object' &&
                              'stopped' in result &&
                              result.stopped === false
                          ),
                  )
                  .catch(() => false)
            : Promise.resolve(false),
        directory
            ? disableSessionSchedules(
                  directory,
                  removed.project_id,
                  new Set([removed.worker_session_id]),
              )
            : Promise.resolve(),
    ]);
    return { worker_id: removed.worker_id, stopped };
}

export async function sweepDueForceStops(
    board: Board,
    directory: string,
    sessionControl?: SessionControl,
    now = Date.now(),
    graceMs = WIND_DOWN_GRACE_MS,
    settleMs = COMPLETE_SETTLE_MS,
) {
    const pending = board.pendingForceStops(graceMs, settleMs);
    const stopped: number[] = [];
    for (const shift of pending) {
        if (shift.due_at > now) continue;
        const sessions = new Set<string>([
            shift.lead_session_id,
            ...board.workerSessionsForShift(shift.shift_id),
        ]);
        await disableSessionSchedules(directory, shift.project_id, sessions);
        for (const id of sessions) {
            await sessionControl?.stop(id).catch(() => {});
        }
        board.markSessionsStopped(shift.shift_id);
        stopped.push(shift.shift_id);
    }
    return stopped;
}
