import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { TaskBoardError } from './task-board-error.ts';

const SCHEDULER_UNAVAILABLE = 'Could not reach the OpenChamber Desktop scheduler.';
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const CHATS_DESTINATION = 'openchamber:chats';
// Desktop ignores one-time tasks within five seconds of startup. Leave time for its save and sync.
export const LAUNCHER_LEAD_TIME_MS = 15_000;

export const WIND_DOWN_PROMPT =
    'End this On-Call shift now. You have 5 minutes to wind down. Stop starting new work, create any tickets needed for important findings or follow-ups, free up any resources you occupy, and send the same wind-down instruction to every active worker chat under you so they stop their automations and jobs too. Once complete, call cpk_complete_wind_down and stop yourself.';

class DesktopResponseError extends Error {
    readonly status: number | undefined;
    readonly detail: unknown;

    constructor(status: number | undefined, detail: unknown) {
        super('Desktop did not accept the request.');
        this.status = status;
        this.detail = detail;
    }
}

export interface CoverageLauncherTarget {
    projectId: string;
    model: string;
    prompt: string;
}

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

async function readBoundedJson(response: Response): Promise<unknown> {
    if (!response.body) return JSON.parse(await response.text());
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX_RESPONSE_BYTES) {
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
): Promise<Record<string, unknown>> {
    const response = await fetch(`http://127.0.0.1:${port}/api/openchamber/control`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify({ action, input }),
        signal: AbortSignal.timeout(timeout),
    });
    const data = await readBoundedJson(response);
    if (response.status !== 200)
        throw new DesktopResponseError(response.status, record(data)?.error);
    return object(data);
}

export async function desktopControl(
    directory: string,
    action:
        | 'schedule.status'
        | 'schedule.create'
        | 'schedule.list'
        | 'schedule.toggle'
        | 'schedule.update'
        | 'schedule.delete'
        | 'session.send',
    input: object,
): Promise<Record<string, unknown>> {
    const timeout = action === 'schedule.status' ? 2500 : 8000;
    try {
        const port = await getDesktopPort(directory);
        try {
            return await postControl(port, action, input, timeout);
        } catch (error) {
            if (error instanceof DesktopResponseError) throw error;
            const current = await getDesktopPort(directory);
            if (current === port) throw error;
            return await postControl(current, action, input, timeout);
        }
    } catch (error) {
        if (error instanceof TaskBoardError) throw error;
        if (error instanceof DesktopResponseError) {
            const { status, detail } = error;
            if (status === 404 && detail === 'Project not found')
                throw new TaskBoardError('Desktop could not find the launcher project.', 404);
            if (
                status === 400 &&
                typeof detail === 'string' &&
                detail.startsWith('unknown model: ')
            )
                throw new TaskBoardError('Desktop does not recognize the launcher model.', 400);
            if (status === 404 && action === 'schedule.delete') return { deleted: false };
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
) {
    try {
        await desktopControl(directory, 'session.send', {
            ...target,
            prompt: WIND_DOWN_PROMPT,
        });
        return true;
    } catch {
        return false;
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

export function validateLauncherStart(startsAt: number) {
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

export function oneTimeFields(startsAt: number) {
    const when = new Date(startsAt).toISOString();
    return { once: when.slice(0, 10), time: when.slice(11, 16), timezone: 'UTC' };
}

export async function createCoverageLauncher(
    directory: string,
    launcher: CoverageLauncherTarget & { name: string; startsAt: number },
): Promise<string> {
    const { projectId, model, prompt } = coverageLauncherTarget(launcher);
    const { name, startsAt } = launcher;
    if (!exactText(name, 80)) throw new TaskBoardError('The coverage launcher needs a valid name.');
    validateLauncherStart(startsAt);
    const created = await desktopControl(directory, 'schedule.create', {
        projectId,
        name,
        model,
        prompt,
        ...oneTimeFields(startsAt),
        permissionAutoAccept: false,
    });
    const task = record(created.task);
    if (typeof task?.id !== 'string' || !task.id) {
        throw new TaskBoardError('Desktop did not return a task ID for the launcher.', 503);
    }
    return task.id;
}

export async function moveCoverageLauncher(
    directory: string,
    projectId: string,
    taskId: string,
    startsAt: number,
): Promise<void> {
    validateLauncherStart(startsAt);
    await desktopControl(directory, 'schedule.update', {
        projectId,
        taskId,
        ...oneTimeFields(startsAt),
    });
}

export async function deleteCoverageLauncher(
    directory: string,
    projectId: string,
    taskId: string,
): Promise<void> {
    try {
        await desktopControl(directory, 'schedule.delete', { projectId, taskId });
    } catch {
        await desktopControl(directory, 'schedule.toggle', { projectId, taskId, disabled: true });
    }
}

export async function createWindDownTask(
    directory: string,
    {
        projectId,
        targetSessionId,
        name,
        endsAt,
    }: { projectId: string; targetSessionId: string; name: string; endsAt: number },
): Promise<string | null> {
    if (!Number.isSafeInteger(endsAt) || endsAt <= Date.now() + LAUNCHER_LEAD_TIME_MS) return null;
    try {
        const created = await desktopControl(directory, 'schedule.create', {
            projectId,
            targetSessionId,
            name,
            prompt: WIND_DOWN_PROMPT,
            ...oneTimeFields(endsAt),
        });
        const id = record(created.task)?.id;
        return typeof id === 'string' && id ? id : null;
    } catch {
        return null;
    }
}

export async function readLauncherSessionId(
    directory: string,
    projectId: string,
    taskId: string,
): Promise<string | null> {
    try {
        const listing = await desktopControl(directory, 'schedule.list', { projectId });
        if (!Array.isArray(listing.tasks)) return null;
        const task = listing.tasks.map(record).find((entry) => entry?.id === taskId);
        const sessionId = record(task?.state)?.lastSessionId;
        return typeof sessionId === 'string' && sessionId ? sessionId : null;
    } catch {
        return null;
    }
}

export async function disableSessionSchedules(
    directory: string,
    projectId: string,
    sessionIds: ReadonlySet<string>,
): Promise<void> {
    if (sessionIds.size === 0) return;
    try {
        const listing = await desktopControl(directory, 'schedule.list', { projectId });
        if (!Array.isArray(listing.tasks)) return;
        for (const entry of listing.tasks.map(record)) {
            if (
                entry &&
                entry.enabled === true &&
                typeof entry.id === 'string' &&
                typeof entry.targetSessionId === 'string' &&
                sessionIds.has(entry.targetSessionId)
            ) {
                await deleteCoverageLauncher(directory, projectId, entry.id).catch(() => {});
            }
        }
    } catch {
        // Best-effort cleanup of targetSessionId schedules.
    }
}
