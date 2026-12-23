import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Agent, request } from 'node:http';
import { createConnection } from 'node:net';
import { dirname, isAbsolute, join } from 'node:path';
import { TaskBoardError } from './task-board-error.ts';

const SCHEDULER_UNAVAILABLE = 'Could not reach the OpenChamber Desktop scheduler.';
const LAUNCHER_UNCONFIRMED = 'Could not confirm the native coverage launcher.';
const MAX_RESPONSE_BYTES = 128_000;
const MAX_SCHEDULE_LIST_BYTES = 4 * 1024 * 1024;
export const CHATS_DESTINATION = 'openchamber:chats';
const CHATS_UNVERIFIED =
    'Desktop Chats could not be verified as a separate scheduling destination.';
// Desktop ignores one-time tasks within five seconds of startup. Leave time for its save and sync.
export const LAUNCHER_LEAD_TIME_MS = 15_000;

class DesktopResponseError extends Error {
    readonly status: number | undefined;
    readonly detail: unknown;

    constructor(status: number | undefined, detail: unknown) {
        super('Desktop did not accept the request.');
        this.status = status;
        this.detail = detail;
    }
}

export class NativeLauncherRejectedError extends TaskBoardError {}

function record(value: unknown): Record<string, unknown> | undefined {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
}

function object(value: unknown): Record<string, unknown> {
    const result = record(value);
    if (result) return result;
    throw new Error('Expected a JSON object.');
}

async function getDesktopPort(directory: string): Promise<number> {
    const settings = join(dirname(dirname(directory)), 'settings.json');
    const override = await readFile(join(directory, 'desktop-control.json'), 'utf8').catch(
        (error) => {
            if (error.code !== 'ENOENT') throw error;
            return undefined;
        },
    );
    const port =
        override === undefined
            ? object(JSON.parse(await readFile(settings, 'utf8'))).desktopLocalPort
            : object(JSON.parse(override)).port;
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new TaskBoardError('The Desktop port must be a whole number from 1 to 65535.', 503);
    }
    return port;
}

function desktopJson(
    agent: Agent,
    port: number,
    path: string,
    input: object | undefined,
    timeout = 2500,
    responseLimit = MAX_RESPONSE_BYTES,
    beforeSend?: () => void,
) {
    const body = input === undefined ? undefined : JSON.stringify(input);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
        const call = request(
            {
                hostname: '127.0.0.1',
                port,
                path,
                method: body === undefined ? 'GET' : 'POST',
                agent,
                headers:
                    body === undefined
                        ? undefined
                        : {
                              'content-type': 'application/json',
                              'content-length': Buffer.byteLength(body),
                          },
                signal: AbortSignal.timeout(timeout),
            },
            async (response) => {
                response.on('error', reject);
                try {
                    const chunks: Buffer[] = [];
                    let size = 0;
                    for await (const chunk of response) {
                        size += chunk.length;
                        if (size > responseLimit)
                            throw new Error('The Desktop response is too large.');
                        chunks.push(chunk);
                    }
                    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    if (response.statusCode !== 200)
                        throw new DesktopResponseError(response.statusCode, record(data)?.error);
                    resolve(object(data));
                } catch (error) {
                    reject(error);
                }
            },
        );
        call.once('error', reject);
        if (!beforeSend) {
            call.end(body);
            return;
        }
        call.once('socket', (socket) => {
            if (!call.reusedSocket || socket.destroyed || !socket.writable) {
                call.destroy(new Error('The verified connection closed before the write.'));
                return;
            }
            try {
                beforeSend();
                call.end(body);
            } catch (error) {
                call.destroy();
                reject(error);
            }
        });
    });
}

async function verifyChatsScope(agent: Agent, port: number) {
    const { projects } = await desktopJson(agent, port, '/api/openchamber/control', {
        action: 'projects.list',
        input: {},
    });
    if (!Array.isArray(projects)) throw new TaskBoardError(CHATS_UNVERIFIED, 409);
    const scopes = projects.map(record);
    const chats = scopes.filter((project) => project?.id === CHATS_DESTINATION);
    const root = chats[0]?.path;
    if (chats.length !== 1 || typeof root !== 'string' || !isAbsolute(root))
        throw new TaskBoardError(CHATS_UNVERIFIED, 409);

    // The built-in Chats scope uses this storage ID but is absent from project identities,
    // which are the only project task scopes enumerated by the account sync adapter.
    const normalized = root.replaceAll('\\', '/').replace(/\/+$/g, '') || root;
    const storageId = `path_${Buffer.from(normalized.trim(), 'utf8').toString('base64url')}`;
    if (scopes.some((project) => project?.id === storageId))
        throw new TaskBoardError(CHATS_UNVERIFIED, 409);
    const identity = await desktopJson(
        agent,
        port,
        `/api/projects/${storageId}/identity`,
        undefined,
    );
    if (identity.projectId !== storageId || identity.identity !== null)
        throw new TaskBoardError(CHATS_UNVERIFIED, 409);
}

async function verifiedControl(
    directory: string,
    instanceId: string,
    action:
        | 'schedule.status'
        | 'schedule.create'
        | 'schedule.list'
        | 'schedule.toggle'
        | 'schedule.update'
        | 'session.send',
    input: object,
    onWrite?: () => void,
    ownedTask?: { launcher: BoundCoverageLauncher; taskId: string },
) {
    const changesOwnedTask = action === 'schedule.toggle' || action === 'schedule.update';
    const writesSchedule = action === 'schedule.create' || changesOwnedTask;
    const sendsPrompt = action === 'session.send';
    if (changesOwnedTask && (!ownedTask || !onWrite))
        throw new Error('Changing a native task requires a saved launcher and claim.');
    if (sendsPrompt && !onWrite)
        throw new Error('Sending a wind-down prompt requires a saved request.');
    let writeAttempted = false;
    async function check(port: number) {
        const agent = new Agent({ keepAlive: true, maxSockets: 1 });
        const socket = createConnection({ host: '127.0.0.1', port });
        let assigned = false;
        agent.createConnection = (_options, callback) => {
            if (!assigned) {
                assigned = true;
                return socket;
            }
            // A replacement listener on this port has not passed the probe.
            queueMicrotask(() => callback?.(new Error('The verified connection closed.'), socket));
            return undefined;
        };
        try {
            const probe = await desktopJson(agent, port, '/api/guests/cockpit/service/request', {
                method: 'GET',
                path: '/health',
            });
            if (
                probe.status !== 200 ||
                typeof probe.body !== 'string' ||
                object(JSON.parse(probe.body)).instance_id !== instanceId
            ) {
                throw new TaskBoardError(
                    'This port does not identify the Desktop running the extension.',
                    503,
                );
            }
            if (writesSchedule) await verifyChatsScope(agent, port);
            if (ownedTask) {
                const listing = await desktopJson(
                    agent,
                    port,
                    '/api/openchamber/control',
                    {
                        action: 'schedule.list',
                        input: { projectId: ownedTask.launcher.projectId },
                    },
                    8000,
                    MAX_SCHEDULE_LIST_BYTES,
                );
                const match = matchCoverageTask(listing, ownedTask.launcher, ownedTask.taskId);
                if (
                    action === 'schedule.toggle' &&
                    observedCancellation(match, ownedTask.launcher.startsAt)
                )
                    return {};
                if (
                    match?.task.enabled !== true ||
                    !unstartedTaskState(match.state) ||
                    match.state.nextRunAt !== ownedTask.launcher.startsAt
                ) {
                    throw new TaskBoardError(
                        'Desktop did not confirm the saved future launcher.',
                        409,
                    );
                }
            }
            return await desktopJson(
                agent,
                port,
                '/api/openchamber/control',
                { action, input },
                action === 'schedule.status' ? 2500 : 8000,
                action === 'schedule.list' ? MAX_SCHEDULE_LIST_BYTES : MAX_RESPONSE_BYTES,
                writesSchedule || sendsPrompt
                    ? () => {
                          onWrite?.();
                          writeAttempted = true;
                      }
                    : undefined,
            );
        } finally {
            agent.destroy();
        }
    }

    try {
        const port = await getDesktopPort(directory);
        try {
            return await check(port);
        } catch (error) {
            if (writeAttempted) throw error;
            const current = await getDesktopPort(directory);
            if (current === port) throw error;
            return await check(current);
        }
    } catch (error) {
        if (error instanceof TaskBoardError) throw error;
        if (
            action === 'schedule.create' &&
            writeAttempted &&
            error instanceof DesktopResponseError
        ) {
            const { status, detail } = error;
            // In 2.11.2 these are validated before scheduling state is persisted.
            if (status === 404 && detail === 'Project not found')
                throw new NativeLauncherRejectedError(
                    'Desktop could not find the launcher project.',
                    404,
                );
            if (
                status === 400 &&
                typeof detail === 'string' &&
                detail.startsWith('unknown model: ')
            )
                throw new NativeLauncherRejectedError(
                    'Desktop does not recognize the launcher model.',
                    400,
                );
        }
        throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
    }
}

export async function desktopSchedulerStatus(directory: string, instanceId: string) {
    const data = await verifiedControl(directory, instanceId, 'schedule.status', {});
    const counts = [data.enabledScheduledTasksCount, data.runningScheduledTasksCount];
    if (
        !counts.every(
            (count) => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
        )
    ) {
        throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
    }
    return { available: true };
}

export async function sendWindDownPrompt(
    directory: string,
    instanceId: string,
    target: { sessionId: string; projectId: string },
    claim: () => void,
) {
    let attempted = false;
    try {
        const result = await verifiedControl(
            directory,
            instanceId,
            'session.send',
            {
                ...target,
                prompt: 'End this On-Call shift now. Stop starting new work. Ask every agent you spawned for this shift to wind down its own agents, tasks, and processes recursively. Stop this shift’s recurring checks and waits, save any completed findings, and then stop yourself.',
            },
            () => {
                claim();
                attempted = true;
            },
        );
        if (result.sessionId === target.sessionId && result.dispatchedAsCommand === false) {
            if (result.promptDispatched === true) return 'accepted';
            if (result.promptDispatched === false) return 'failed';
        }
        return 'unconfirmed';
    } catch {
        return attempted ? 'unconfirmed' : 'failed';
    }
}

export interface CoverageLauncherTarget {
    projectId: string;
    model: string;
    prompt: string;
}

interface CoverageLauncher extends CoverageLauncherTarget {
    name: string;
    startsAt: number;
}

type BoundCoverageLauncher = Omit<CoverageLauncher, 'prompt'> & { promptDigest: string };

export function launcherPromptDigest(prompt: string) {
    return createHash('sha256').update(prompt).digest('hex');
}

function exactText(value: unknown, limit: number): value is string {
    return (
        typeof value === 'string' &&
        value.length > 0 &&
        value.length <= limit &&
        value.trim() === value &&
        !value.includes('\0')
    );
}

function validateLauncherStart(startsAt: number) {
    if (
        !Number.isSafeInteger(startsAt) ||
        startsAt <= Date.now() + LAUNCHER_LEAD_TIME_MS ||
        startsAt % 60_000 !== 0 ||
        startsAt >= 253_402_300_800_000
    ) {
        throw new TaskBoardError('Choose a whole-minute launcher start more than 15 seconds away.');
    }
}

export function coverageLauncherTarget(input: unknown): CoverageLauncherTarget {
    const { projectId, model, prompt } = record(input) ?? {};
    if (!exactText(projectId, 1024) || !exactText(prompt, 20_000))
        throw new TaskBoardError('The coverage launcher needs a valid project and prompt.');
    if (!exactText(model, 1024) || !/^[^/\s]+\/\S+$/.test(model))
        throw new TaskBoardError('Choose a native model for the coverage launcher.');
    if (projectId !== CHATS_DESTINATION)
        throw new TaskBoardError('Choose the Desktop Chats destination for coverage.', 409);
    return { projectId, model, prompt };
}

function oneTimeFields(startsAt: number) {
    const when = new Date(startsAt).toISOString();
    return { once: when.slice(0, 10), time: when.slice(11, 16), timezone: 'UTC' };
}

export async function scheduleCoverageLauncher(
    directory: string,
    instanceId: string,
    launcher: CoverageLauncher,
    persistence?: { claim: () => void; acknowledge: (taskId: string | null) => void },
) {
    const { projectId, model, prompt } = coverageLauncherTarget(launcher);
    const { name, startsAt } = launcher;
    if (!exactText(name, 80)) throw new TaskBoardError('The coverage launcher needs a valid name.');
    validateLauncherStart(startsAt);

    let attempted = false;
    // undefined is a lost acknowledgment; null is a reply that failed to identify the task.
    let writtenId: string | null | undefined;
    try {
        const created = await verifiedControl(
            directory,
            instanceId,
            'schedule.create',
            {
                projectId,
                name,
                model,
                prompt,
                ...oneTimeFields(startsAt),
                permissionAutoAccept: false,
            },
            () => {
                validateLauncherStart(startsAt);
                persistence?.claim();
                attempted = true;
            },
        );
        const id = record(created.task)?.id;
        writtenId = typeof id === 'string' && id ? id : null;
    } catch (error) {
        if (!attempted || (error instanceof TaskBoardError && error.status !== 503)) throw error;
        // The native write may have landed. Confirm by readback instead of sending it again.
    }

    if (writtenId !== undefined) persistence?.acknowledge(writtenId);
    return readCoverageLauncher(
        directory,
        instanceId,
        {
            ...launcher,
            promptDigest: launcherPromptDigest(prompt),
        },
        writtenId,
    );
}

function matchCoverageTask(
    result: Record<string, unknown>,
    { name, model, promptDigest, startsAt }: BoundCoverageLauncher,
    writtenId?: string | null,
) {
    const modelSplit = model.indexOf('/');
    const { once, time, timezone } = oneTimeFields(startsAt);
    if (!Array.isArray(result.tasks)) throw new Error('Native schedule list is missing.');
    const matches = result.tasks.map(record).filter((task) => task?.name === name);
    const task = matches.length === 1 ? matches[0] : undefined;
    const schedule = record(task?.schedule);
    const execution = record(task?.execution);
    const state = record(task?.state);
    if (
        typeof task?.id === 'string' &&
        task.id &&
        (writtenId === undefined || task.id === writtenId) &&
        !task.targetSessionId &&
        !task.runInWorktree &&
        !task.loopFile &&
        schedule?.kind === 'once' &&
        schedule.date === once &&
        schedule.time === time &&
        schedule.timezone === timezone &&
        typeof execution?.prompt === 'string' &&
        launcherPromptDigest(execution.prompt) === promptDigest &&
        !execution.check &&
        !execution.checkOnChange &&
        !execution.permissionAutoAccept &&
        !execution.useDefaults &&
        !execution.agent &&
        !execution.variant &&
        !execution.goalEnabled &&
        execution.providerID === model.slice(0, modelSplit) &&
        execution.modelID === model.slice(modelSplit + 1)
    )
        return { task, taskId: task.id, state };
}

function unstartedTaskState(
    state: Record<string, unknown> | undefined,
): state is Record<string, unknown> {
    return (
        state !== undefined &&
        state.lastRunAt == null &&
        state.lastScheduledFor == null &&
        state.lastSessionId == null &&
        state.runningOwner == null &&
        state.waitingForFolder == null &&
        state.sendRetry == null &&
        (state.lastStatus == null || state.lastStatus === 'idle')
    );
}

function observedCancellation(match: ReturnType<typeof matchCoverageTask>, startsAt: number) {
    if (!match || !unstartedTaskState(match.state) || match.state.nextRunAt != null) return;
    if (match.task.enabled === false) return 'disabled';
    // A once schedule that was missed can stay enabled in Desktop but has no future run.
    if (match.task.enabled === true && Date.now() > startsAt + LAUNCHER_LEAD_TIME_MS)
        return 'missed';
}

export async function disableCoverageLauncher(
    directory: string,
    instanceId: string,
    launcher: BoundCoverageLauncher,
    taskId: string,
    claim?: () => void,
) {
    if (claim) {
        if (launcher.projectId !== CHATS_DESTINATION)
            throw new TaskBoardError(CHATS_UNVERIFIED, 409);
        let attempted = false;
        try {
            await verifiedControl(
                directory,
                instanceId,
                'schedule.toggle',
                { projectId: launcher.projectId, taskId, disabled: true },
                () => {
                    validateLauncherStart(launcher.startsAt);
                    claim();
                    attempted = true;
                },
                { launcher, taskId },
            );
        } catch (error) {
            if (!attempted) throw error;
        }
    }
    try {
        const listing = await verifiedControl(directory, instanceId, 'schedule.list', {
            projectId: launcher.projectId,
        });
        const result = observedCancellation(
            matchCoverageTask(listing, launcher, taskId),
            launcher.startsAt,
        );
        if (result) return result;
    } catch {
        // Keep the saved disable claim when readback is unavailable.
    }
    throw new TaskBoardError('Could not confirm the native launcher was disabled.', 503);
}

export async function moveCoverageLauncher(
    directory: string,
    instanceId: string,
    launcher: BoundCoverageLauncher,
    taskId: string,
    startsAt: number,
    claim?: () => void,
) {
    if (claim) {
        if (launcher.projectId !== CHATS_DESTINATION)
            throw new TaskBoardError(CHATS_UNVERIFIED, 409);
        validateLauncherStart(launcher.startsAt);
        validateLauncherStart(startsAt);
        let attempted = false;
        try {
            await verifiedControl(
                directory,
                instanceId,
                'schedule.update',
                { projectId: launcher.projectId, taskId, ...oneTimeFields(startsAt) },
                () => {
                    validateLauncherStart(launcher.startsAt);
                    validateLauncherStart(startsAt);
                    claim();
                    attempted = true;
                },
                { launcher, taskId },
            );
        } catch (error) {
            if (!attempted) throw error;
        }
    }
    return readCoverageLauncher(directory, instanceId, { ...launcher, startsAt }, taskId);
}

export async function readCoverageLauncher(
    directory: string,
    instanceId: string,
    launcher: BoundCoverageLauncher,
    writtenId?: string | null,
) {
    const { projectId, startsAt } = launcher;
    try {
        const result = await verifiedControl(directory, instanceId, 'schedule.list', { projectId });
        const receipt = observedLaunch(matchCoverageTask(result, launcher, writtenId), startsAt);
        if (receipt) return receipt;
    } catch {
        // Even a second connection failure must not turn readback into another create.
    }
    throw new TaskBoardError(LAUNCHER_UNCONFIRMED, 503);
}

function observedLaunch(match: ReturnType<typeof matchCoverageTask>, startsAt: number) {
    if (!match) return;
    const { task, taskId, state } = match;
    if (task.enabled === true && state?.nextRunAt === startsAt)
        return { taskId, nextRunAt: startsAt };
    if (
        startsAt <= Date.now() &&
        state?.lastScheduledFor === startsAt &&
        typeof state.lastRunAt === 'number' &&
        Number.isFinite(state.lastRunAt)
    )
        return { taskId, nextRunAt: null, lastScheduledFor: startsAt };
}

export async function readOriginalCoverageLauncher(
    directory: string,
    instanceId: string,
    launcher: BoundCoverageLauncher,
    taskId: string,
) {
    const listing = await verifiedControl(directory, instanceId, 'schedule.list', {
        projectId: launcher.projectId,
    });
    const match = matchCoverageTask(listing, launcher, taskId);
    if (observedLaunch(match, launcher.startsAt)) return 'retained';
    const stopped = observedCancellation(match, launcher.startsAt);
    if (stopped) return stopped;
    throw new TaskBoardError('Could not verify the original native launcher.', 503);
}
