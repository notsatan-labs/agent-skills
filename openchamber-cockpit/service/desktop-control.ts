import { readFile } from 'node:fs/promises';
import { Agent, request } from 'node:http';
import { createConnection } from 'node:net';
import { dirname, join } from 'node:path';
import { TaskBoardError } from './task-board-error.ts';

const SCHEDULER_UNAVAILABLE = 'Could not reach the OpenChamber Desktop scheduler.';
const MAX_RESPONSE_BYTES = 128_000;

function object(value: unknown): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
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

function desktopPost(agent: Agent, port: number, path: string, input: object) {
    const body = JSON.stringify(input);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
        const call = request(
            {
                hostname: '127.0.0.1',
                port,
                path,
                method: 'POST',
                agent,
                headers: {
                    'content-type': 'application/json',
                    'content-length': Buffer.byteLength(body),
                },
                signal: AbortSignal.timeout(2500),
            },
            async (response) => {
                response.on('error', reject);
                try {
                    if (response.statusCode !== 200) {
                        response.resume();
                        throw new Error('Desktop did not accept the request.');
                    }
                    const chunks: Buffer[] = [];
                    let size = 0;
                    for await (const chunk of response) {
                        size += chunk.length;
                        if (size > MAX_RESPONSE_BYTES)
                            throw new Error('The Desktop response is too large.');
                        chunks.push(chunk);
                    }
                    resolve(object(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
                } catch (error) {
                    reject(error);
                }
            },
        );
        call.once('error', reject);
        call.end(body);
    });
}

export async function desktopSchedulerStatus(directory: string, instanceId: string) {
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
            const probe = await desktopPost(agent, port, '/api/guests/cockpit/service/request', {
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
            const data = await desktopPost(agent, port, '/api/openchamber/control', {
                action: 'schedule.status',
                input: {},
            });
            const counts = [data.enabledScheduledTasksCount, data.runningScheduledTasksCount];
            if (
                !counts.every(
                    (count) =>
                        typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
                )
            ) {
                throw new Error('The native scheduler status could not be read.');
            }
            return { available: true };
        } finally {
            agent.destroy();
        }
    }

    try {
        const port = await getDesktopPort(directory);
        try {
            return await check(port);
        } catch (error) {
            const current = await getDesktopPort(directory);
            if (current === port) throw error;
            return await check(current);
        }
    } catch (error) {
        if (error instanceof TaskBoardError) throw error;
        throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
    }
}
