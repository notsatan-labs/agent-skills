import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { openTaskBoard, TaskBoardInputError } from './task-board.ts';

const MAX_BODY_BYTES = 64_000;

function respond(response: ServerResponse, status: number, data: object): void {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
}

async function readTicket(request: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
            request.resume();
            throw new TaskBoardInputError('The ticket request is too large.');
        }
        chunks.push(chunk);
    }
    let data: unknown;
    try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        throw new TaskBoardInputError('The ticket request is not valid JSON.');
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new TaskBoardInputError('The ticket request must be a JSON object.');
    }
    return data as Record<string, unknown>;
}

export function createCockpitServer(board: ReturnType<typeof openTaskBoard>, token: string) {
    if (!token) {
        throw new Error('Cockpit requires a service bearer token.');
    }
    const expected = Buffer.from(`Bearer ${token}`);

    return createServer({ requestTimeout: 15_000 }, async (request, response) => {
        const provided = Buffer.from(request.headers.authorization ?? '');
        if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
            respond(response, 401, { error: 'Unauthorized' });
            return;
        }

        try {
            if (request.method === 'GET' && request.url === '/health') {
                respond(response, 200, { ok: true });
            } else if (request.method === 'GET' && request.url === '/task-board') {
                respond(response, 200, board.snapshot());
            } else if (request.method === 'POST' && request.url === '/tickets') {
                respond(response, 201, board.createTicket(await readTicket(request)));
            } else {
                respond(response, 404, { error: 'Not found' });
            }
        } catch (error) {
            if (error instanceof TaskBoardInputError) {
                respond(response, 400, { error: error.message });
            } else {
                console.error('Cockpit service request failed:', error);
                respond(response, 500, { error: 'Cockpit could not complete the request.' });
            }
        }
    });
}

if (import.meta.main) {
    const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
    const directory = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
    const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
    if (
        !process.versions.electron ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        !directory ||
        !isAbsolute(directory) ||
        !token
    ) {
        throw new Error('Launch Cockpit through OpenChamber Desktop.');
    }

    process.umask(0o077);
    const board = openTaskBoard(join(directory, 'cockpit.sqlite'));
    const server = createCockpitServer(board, token);
    server.once('close', () => board.close());
    server.listen(port, '127.0.0.1');
    process.once('SIGTERM', () => server.close());
}
