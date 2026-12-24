import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { TaskBoardError } from './task-board-error.ts';

const SCHEDULER_UNAVAILABLE = 'Could not reach the OpenChamber Desktop scheduler.';
const LAUNCHER_UNCONFIRMED = 'Could not confirm the native coverage launcher.';
const MAX_RESPONSE_BYTES = 128_000;
const MAX_SCHEDULE_LIST_BYTES = 4 * 1024 * 1024;
export const CHATS_DESTINATION = 'openchamber:chats';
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
    const port = object(JSON.parse(await readFile(settings, 'utf8'))).desktopLocalPort;
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new TaskBoardError('The Desktop port must be a whole number from 1 to 65535.', 503);
    }
    return port;
}

async function readBoundedJson(response: Response, limit: number): Promise<unknown> {
    if (!response.body) return JSON.parse(await response.text());
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) {
                await reader.cancel();
                throw new Error('The Desktop response is too large.');
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function postControl(
    port: number,
    action: string,
    input: object,
    timeout: number,
    limit: number,
): Promise<Record<string, unknown>> {
    const response = await fetch(`http://127.0.0.1:${port}/api/openchamber/control`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify({ action, input }),
        signal: AbortSignal.timeout(timeout),
    });
    const data = await readBoundedJson(response, limit);
    if (response.status !== 200)
        throw new DesktopResponseError(response.status, record(data)?.error);
    return object(data);
}

async function desktopControl(
    directory: string,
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
    let writeAttempted = false;
    async function send(port: number) {
        if (ownedTask) {
            const listing = await postControl(
                port,
                'schedule.list',
                { projectId: ownedTask.launcher.projectId },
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
                throw new TaskBoardError('Desktop did not confirm the saved future launcher.', 409);
            }
        }
        if (onWrite) {
            onWrite();
            writeAttempted = true;
        }
        return postControl(
            port,
            action,
            input,
            action === 'schedule.status' ? 2500 : 8000,
            action === 'schedule.list' ? MAX_SCHEDULE_LIST_BYTES : MAX_RESPONSE_BYTES,
        );
    }

    try {
        const port = await getDesktopPort(directory);
        try {
            return await send(port);
        } catch (error) {
            if (writeAttempted) throw error;
            const current = await getDesktopPort(directory);
            if (current === port) throw error;
            return await send(current);
        }
    } catch (error) {
        if (error instanceof TaskBoardError) throw error;
        if (
            action === 'schedule.create' &&
            writeAttempted &&
            error instanceof DesktopResponseError
        ) {
            const { status, detail } = error;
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

export async function desktopSchedulerStatus(directory: string) {
    const data = await desktopControl(directory, 'schedule.status', {});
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
    target: { sessionId: string; projectId: string },
    claim: () => void,
) {
    let attempted = false;
    try {
        const result = await desktopControl(
            directory,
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
        startsAt % 60_000 !== 0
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

async function attemptWrite<T>(
    run: (markAttempted: () => void) => Promise<T>,
    rethrowNon503 = false,
): Promise<T | undefined> {
    let attempted = false;
    try {
        return await run(() => {
            attempted = true;
        });
    } catch (error) {
        if (
            !attempted ||
            (rethrowNon503 && error instanceof TaskBoardError && error.status !== 503)
        )
            throw error;
        return undefined;
    }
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
        schedule?.kind === 'once' &&
        schedule.date === once &&
        schedule.time === time &&
        schedule.timezone === timezone &&
        typeof execution?.prompt === 'string' &&
        launcherPromptDigest(execution.prompt) === promptDigest &&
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
        (state.lastStatus == null || state.lastStatus === 'idle')
    );
}

function observedCancellation(match: ReturnType<typeof matchCoverageTask>, startsAt: number) {
    if (!match || !unstartedTaskState(match.state) || match.state.nextRunAt != null) return;
    if (match.task.enabled === false) return 'disabled';
    if (match.task.enabled === true && Date.now() > startsAt + LAUNCHER_LEAD_TIME_MS)
        return 'missed';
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

export async function scheduleCoverageLauncher(
    directory: string,
    launcher: CoverageLauncher,
    persistence?: { claim: () => void; acknowledge: (taskId: string | null) => void },
) {
    const { projectId, model, prompt } = coverageLauncherTarget(launcher);
    const { name, startsAt } = launcher;
    if (!exactText(name, 80)) throw new TaskBoardError('The coverage launcher needs a valid name.');
    validateLauncherStart(startsAt);

    const created = await attemptWrite(
        (markAttempted) =>
            desktopControl(
                directory,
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
                    markAttempted();
                },
            ),
        true,
    );
    const id = record(created?.task)?.id;
    const writtenId = created === undefined ? undefined : typeof id === 'string' && id ? id : null;
    if (writtenId !== undefined) persistence?.acknowledge(writtenId);
    return readCoverageLauncher(
        directory,
        { ...launcher, promptDigest: launcherPromptDigest(prompt) },
        writtenId,
    );
}

export async function disableCoverageLauncher(
    directory: string,
    launcher: BoundCoverageLauncher,
    taskId: string,
    claim?: () => void,
) {
    if (claim) {
        if (launcher.projectId !== CHATS_DESTINATION)
            throw new TaskBoardError('Choose the Desktop Chats destination for coverage.', 409);
        await attemptWrite((markAttempted) =>
            desktopControl(
                directory,
                'schedule.toggle',
                { projectId: launcher.projectId, taskId, disabled: true },
                () => {
                    validateLauncherStart(launcher.startsAt);
                    claim();
                    markAttempted();
                },
                { launcher, taskId },
            ),
        );
    }
    try {
        const listing = await desktopControl(directory, 'schedule.list', {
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
    launcher: BoundCoverageLauncher,
    taskId: string,
    startsAt: number,
    claim?: () => void,
) {
    if (claim) {
        if (launcher.projectId !== CHATS_DESTINATION)
            throw new TaskBoardError('Choose the Desktop Chats destination for coverage.', 409);
        validateLauncherStart(launcher.startsAt);
        validateLauncherStart(startsAt);
        await attemptWrite((markAttempted) =>
            desktopControl(
                directory,
                'schedule.update',
                { projectId: launcher.projectId, taskId, ...oneTimeFields(startsAt) },
                () => {
                    claim();
                    markAttempted();
                },
                { launcher, taskId },
            ),
        );
    }
    return readCoverageLauncher(directory, { ...launcher, startsAt }, taskId);
}

export async function readCoverageLauncher(
    directory: string,
    launcher: BoundCoverageLauncher,
    writtenId?: string | null,
) {
    const { projectId, startsAt } = launcher;
    try {
        const result = await desktopControl(directory, 'schedule.list', { projectId });
        const receipt = observedLaunch(matchCoverageTask(result, launcher, writtenId), startsAt);
        if (receipt) return receipt;
    } catch {
        // Even a second connection failure must not turn readback into another create.
    }
    throw new TaskBoardError(LAUNCHER_UNCONFIRMED, 503);
}
