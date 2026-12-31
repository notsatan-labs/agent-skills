import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { createServiceHost } from '@openchamber/sdk';
import type { OnCallReport, TaskTicket } from '../contracts.ts';
import { applyFleetAction } from './coverage-fleet-store.ts';
import {
    COMPLETE_SETTLE_MS,
    cancelCoverageWindow,
    completeLeadWindDown,
    createCoverage,
    editCoverage,
    endCoverageShift,
    registerLead,
    removeWorkerAndStop,
    type SessionControl,
    sweepDueForceStops,
    WIND_DOWN_GRACE_MS,
} from './coverage-launch.ts';
import { planCoverage } from './coverage-plan.ts';
import { desktopSchedulerStatus } from './desktop-control.ts';
import { refreshPrompts, renderPrompts } from './prompt-rendering.ts';
import {
    publishReportingAddress,
    removeReportingAddress,
    reportingFile,
} from './reporting-address.ts';
import { openTaskBoard } from './task-board.ts';
import { isSessionId, TaskBoardError } from './task-board-error.ts';
import { publishedComments } from './ticket-comments.ts';

const MAX_BODY_BYTES = 128_000; // Fits a full ticket with JSON-escaped notes and source metadata.

function respond(response: ServerResponse, status: number, data: object): void {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
}

function reportingSession(request: IncomingMessage) {
    const caller = request.headers['x-reporting-session'];
    if (!isSessionId(caller)) {
        throw new TaskBoardError('A known agent chat is required.', 403);
    }
    return caller;
}

function publishedTicket(ticket: TaskTicket | OnCallReport) {
    return {
        ...ticket,
        comments: publishedComments(ticket.comments),
    };
}

function permittedReportChanges(changes: unknown) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
        throw new TaskBoardError('The report changes must be a JSON object.');
    }
    const { title, body_md, bucket, report_status, priority_rank, sources } = changes as Record<
        string,
        unknown
    >;
    return { title, body_md, bucket, report_status, priority_rank, sources };
}

async function readTicket(request: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
            request.resume();
            throw new TaskBoardError('The request is too large.');
        }
        chunks.push(chunk);
    }
    let data: unknown;
    try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        throw new TaskBoardError('The request is not valid JSON.');
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new TaskBoardError('The request must be a JSON object.');
    }
    return data as Record<string, unknown>;
}

export function createBoardServer(
    board: ReturnType<typeof openTaskBoard>,
    token: string,
    directory?: string,
    reportingToken?: string,
    {
        sessionControl,
        onScheduleChanged,
    }: { sessionControl?: SessionControl; onScheduleChanged?: () => void } = {},
) {
    if (!token) {
        throw new Error('A service bearer token is required.');
    }
    if (reportingToken === token) throw new Error('Reporting must use a separate bearer token.');
    const expected = Buffer.from(`Bearer ${token}`);
    const reporting = reportingToken ? Buffer.from(`Bearer ${reportingToken}`) : undefined;
    const instanceId = randomUUID();
    const requireDesktopDir = (message = 'Coverage is available in Desktop.') => {
        if (!directory || !isAbsolute(directory)) throw new TaskBoardError(message, 503);
        return directory;
    };

    return createServer({ requestTimeout: 15_000 }, async (request, response) => {
        const authHeader = request.headers.authorization ?? '';
        if (request.method === 'POST' && request.url === '/automations/report') {
            try {
                const match = /^Bearer ([a-f0-9]{64})$/.exec(authHeader);
                if (!match) {
                    respond(response, 401, { error: 'Unauthorized' });
                    return;
                }
                const { status, detail } = await readTicket(request);
                respond(response, 200, board.reportAutomationByToken(match[1], status, detail));
            } catch (error) {
                if (error instanceof TaskBoardError) {
                    respond(response, error.status, { error: error.message });
                } else {
                    console.error('Service request failed:', error);
                    respond(response, 500, { error: 'Could not complete the request.' });
                }
            }
            return;
        }
        const provided = Buffer.from(authHeader);
        const matches = (bearer: Buffer) =>
            provided.length === bearer.length && timingSafeEqual(provided, bearer);
        const agent = reporting !== undefined && matches(reporting);
        if (!agent && !matches(expected)) {
            respond(response, 401, { error: 'Unauthorized' });
            return;
        }

        try {
            const target = request.url;
            if (!target?.startsWith('/') || target.startsWith('//')) {
                throw new TaskBoardError('The request path is invalid.');
            }
            const url = new URL(target, 'http://127.0.0.1');
            const path = url.pathname;
            if (path.startsWith('/agent/') !== agent) {
                respond(response, 403, { error: 'This credential cannot use that route.' });
                return;
            }
            const ticket = /^\/tickets\/([^/]+)$/.exec(path);
            const comments = /^\/tickets\/([^/]+)\/comments$/.exec(path);
            const report = /^\/on-call\/reports\/([^/]+)$/.exec(path);
            const reportComments = /^\/on-call\/reports\/([^/]+)\/comments$/.exec(path);
            const agentReport = /^\/agent\/reports\/([^/]+)$/.exec(path);
            const agentComments = /^\/agent\/reports\/([^/]+)\/comments$/.exec(path);
            const agentTicket = /^\/agent\/tickets\/([^/]+)$/.exec(path);
            const lane = /^\/lanes\/([^/]+)$/.exec(path);
            const sprint = /^\/sprints\/(\d+)$/.exec(path);
            const coverage = /^\/coverage\/([0-9a-f-]{36})$/.exec(path);
            const coverageCancel = /^\/coverage\/([0-9a-f-]{36})\/cancel$/.exec(path);
            const coverageEndShift = /^\/coverage\/([0-9a-f-]{36})\/end-shift$/.exec(path);
            if (request.method === 'POST' && path === '/agent/coverage/register-lead') {
                const caller = reportingSession(request);
                const dir = requireDesktopDir();
                const { shift_id } = await readTicket(request);
                const registered = await registerLead(board, dir, shift_id, caller, sessionControl);
                onScheduleChanged?.();
                respond(response, 200, registered);
            } else if (request.method === 'POST' && path === '/agent/coverage/complete-wind-down') {
                const caller = reportingSession(request);
                const dir = requireDesktopDir();
                const completed = await completeLeadWindDown(board, dir, caller);
                onScheduleChanged?.();
                respond(response, 200, completed);
            } else if (request.method === 'POST' && path === '/agent/coverage/render-prompts') {
                const caller = reportingSession(request);
                const dir = requireDesktopDir('On-Call prompts are available in Desktop.');
                const { shift_id } = await readTicket(request);
                const shift = board.leadCandidate(shift_id, caller);
                if (shift.lead_session_id !== caller)
                    throw new TaskBoardError('Only the registered Lead can render prompts.', 403);
                if (!shift.active)
                    throw new TaskBoardError(
                        'SHIFT_ENDED: Only the active shift can render prompts.',
                        409,
                    );
                const prepared = renderPrompts(dir);
                if (!prepared)
                    throw new TaskBoardError('No On-Call prompt templates are configured.', 503);
                respond(response, 200, prepared);
            } else if (request.method === 'POST' && path === '/agent/attach-chat') {
                const caller = reportingSession(request);
                const { cpk } = await readTicket(request);
                respond(response, 200, board.attachAgentChat(cpk, caller));
            } else if (request.method === 'GET' && path === '/agent/fleet/workers') {
                const caller = reportingSession(request);
                const rawShift = url.searchParams.get('shift_id');
                const shiftId =
                    rawShift === null
                        ? undefined
                        : /^\d+$/.test(rawShift)
                          ? Number(rawShift)
                          : rawShift;
                respond(response, 200, board.listFleetWorkers(caller, shiftId));
            } else if (request.method === 'POST' && path === '/agent/fleet/remove-worker') {
                const caller = reportingSession(request);
                const { worker_id } = await readTicket(request);
                respond(
                    response,
                    200,
                    await removeWorkerAndStop(board, directory, sessionControl, caller, worker_id),
                );
            } else if (request.method === 'POST' && path.startsWith('/agent/fleet/')) {
                const caller = reportingSession(request);
                const input = await readTicket(request);
                respond(
                    response,
                    200,
                    applyFleetAction(
                        board,
                        path.slice('/agent/fleet/'.length),
                        caller,
                        input,
                        directory ? reportingFile(directory) : undefined,
                    ),
                );
            } else if (request.method === 'POST' && path === '/agent/tickets') {
                const caller = reportingSession(request);
                respond(
                    response,
                    201,
                    publishedTicket(board.createAgentTicket(await readTicket(request), caller)),
                );
            } else if (request.method === 'POST' && path === '/agent/reports') {
                const caller = reportingSession(request);
                respond(
                    response,
                    201,
                    publishedTicket(board.createReport(await readTicket(request), caller)),
                );
            } else if (request.method === 'GET' && agentTicket) {
                reportingSession(request);
                respond(
                    response,
                    200,
                    publishedTicket(board.getReportingTicket(decodeURIComponent(agentTicket[1]))),
                );
            } else if (request.method === 'POST' && agentComments) {
                const caller = reportingSession(request);
                const comment = board.draftComment(
                    decodeURIComponent(agentComments[1]),
                    caller,
                    await readTicket(request),
                );
                respond(response, 200, {
                    comment_id: comment.id,
                    pending: comment.pending_token !== null,
                });
            } else if (request.method === 'PATCH' && agentReport) {
                const caller = reportingSession(request);
                const { expected_detail_revision, changes } = await readTicket(request);
                const updated = board.updateReport(
                    decodeURIComponent(agentReport[1]),
                    {
                        ...permittedReportChanges(changes),
                        expected_detail_revision,
                    },
                    caller,
                );
                respond(response, 200, publishedTicket(updated));
            } else if (request.method === 'GET' && path === '/health') {
                respond(response, 200, { ok: true, instance_id: instanceId });
            } else if (request.method === 'GET' && path === '/on-call/workers') {
                respond(response, 200, board.fleetSnapshot());
            } else if (request.method === 'GET' && path === '/coverage/native') {
                respond(response, 200, await desktopSchedulerStatus(requireDesktopDir()));
            } else if (request.method === 'POST' && path === '/coverage/preview') {
                respond(response, 200, planCoverage(await readTicket(request), Date.now()));
            } else if (request.method === 'GET' && path === '/coverage/current') {
                respond(response, 200, board.coverageDisplay());
            } else if (request.method === 'GET' && path === '/coverage/setup') {
                respond(response, 200, board.coverageSetup());
            } else if (request.method === 'POST' && path === '/coverage') {
                const dir = requireDesktopDir();
                respond(response, 200, await createCoverage(board, dir, await readTicket(request)));
            } else if (request.method === 'GET' && coverage) {
                respond(response, 200, board.coverageReservation(coverage[1]));
            } else if (request.method === 'PATCH' && coverage) {
                const dir = requireDesktopDir();
                const updated = await editCoverage(
                    board,
                    dir,
                    coverage[1],
                    await readTicket(request),
                );
                onScheduleChanged?.();
                respond(response, 200, updated);
            } else if (request.method === 'POST' && coverageEndShift) {
                const dir = requireDesktopDir();
                const { shift_id } = await readTicket(request);
                const updated = await endCoverageShift(board, dir, coverageEndShift[1], shift_id);
                onScheduleChanged?.();
                respond(response, 200, updated);
            } else if (request.method === 'POST' && coverageCancel) {
                const dir = requireDesktopDir();
                const { expected_revision } = await readTicket(request);
                const updated = await cancelCoverageWindow(
                    board,
                    dir,
                    coverageCancel[1],
                    expected_revision,
                );
                onScheduleChanged?.();
                respond(response, 200, updated);
            } else if (request.method === 'GET' && path === '/on-call-board') {
                const limit = url.searchParams.get('limit');
                respond(
                    response,
                    200,
                    board.onCallSnapshot({
                        bucket: url.searchParams.get('bucket') ?? undefined,
                        cursor: url.searchParams.get('cursor') ?? undefined,
                        limit: limit === null ? undefined : Number(limit),
                    }),
                );
            } else if (request.method === 'POST' && path === '/on-call/reports') {
                respond(response, 201, board.createReport(await readTicket(request)));
            } else if (request.method === 'POST' && reportComments) {
                respond(
                    response,
                    200,
                    board.commentAction(
                        decodeURIComponent(reportComments[1]),
                        await readTicket(request),
                        'on_call',
                    ),
                );
            } else if (request.method === 'GET' && report) {
                respond(response, 200, board.getReport(decodeURIComponent(report[1])));
            } else if (request.method === 'PATCH' && report) {
                respond(
                    response,
                    200,
                    board.updateReport(decodeURIComponent(report[1]), await readTicket(request)),
                );
            } else if (request.method === 'GET' && path === '/task-board') {
                const selected = url.searchParams.get('sprint_id');
                const tag = url.searchParams.get('tag_id');
                const priority = url.searchParams.get('priority_rank');
                respond(
                    response,
                    200,
                    board.snapshot({
                        sprint_id: selected === null ? undefined : Number(selected),
                        tag_id: tag === null ? undefined : Number(tag),
                        priority_rank: priority === null ? undefined : Number(priority),
                    }),
                );
            } else if (request.method === 'POST' && path === '/tickets') {
                respond(response, 201, board.createTicket(await readTicket(request)));
            } else if (request.method === 'POST' && comments) {
                respond(
                    response,
                    200,
                    board.commentAction(decodeURIComponent(comments[1]), await readTicket(request)),
                );
            } else if (request.method === 'GET' && ticket) {
                respond(response, 200, board.getTicket(decodeURIComponent(ticket[1])));
            } else if (request.method === 'PATCH' && ticket) {
                respond(
                    response,
                    200,
                    board.updateTicket(decodeURIComponent(ticket[1]), await readTicket(request)),
                );
            } else if (request.method === 'DELETE' && ticket) {
                const { expected_row_version } = await readTicket(request);
                respond(
                    response,
                    200,
                    board.deleteTicket(decodeURIComponent(ticket[1]), expected_row_version),
                );
            } else if (request.method === 'PATCH' && lane) {
                const { name } = await readTicket(request);
                respond(response, 200, board.renameLane(decodeURIComponent(lane[1]), name));
            } else if (request.method === 'POST' && path === '/sprints') {
                respond(response, 201, board.createSprint(await readTicket(request)));
            } else if (request.method === 'PATCH' && sprint) {
                respond(
                    response,
                    200,
                    board.updateSprint(Number(sprint[1]), await readTicket(request)),
                );
            } else {
                respond(response, 404, { error: 'Not found' });
            }
        } catch (error) {
            if (error instanceof TaskBoardError) {
                respond(response, error.status, { error: error.message });
            } else if (error instanceof URIError) {
                respond(response, 400, { error: 'The request path is invalid.' });
            } else {
                console.error('Service request failed:', error);
                respond(response, 500, { error: 'Could not complete the request.' });
            }
        }
    });
}

export function startBoardService(directory: string, port: number, token: string) {
    const board = openTaskBoard(join(directory, 'cockpit.sqlite'));
    refreshPrompts(directory);
    const reportingToken = randomBytes(32).toString('hex');
    const file = reportingFile(directory);
    const serviceHost = createServiceHost({ env: process.env });
    const sessionControl: SessionControl = { stop: (id) => serviceHost.sessions.stop(id) };
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    let sweeping = false;
    let closed = false;

    function armForceStopTimer() {
        if (stopTimer) clearTimeout(stopTimer);
        stopTimer = undefined;
        if (closed || sweeping) return;
        try {
            const pending = board.pendingForceStops(WIND_DOWN_GRACE_MS, COMPLETE_SETTLE_MS);
            if (pending.length === 0) return;
            const nextDue = Math.min(...pending.map((entry) => entry.due_at));
            const delay = Math.min(Math.max(0, nextDue - Date.now()), 0x7fffffff);
            stopTimer = setTimeout(() => {
                stopTimer = undefined;
                if (closed || sweeping) return;
                sweeping = true;
                void sweepDueForceStops(board, directory, sessionControl)
                    .catch(() => {})
                    .finally(() => {
                        sweeping = false;
                        armForceStopTimer();
                    });
            }, delay);
            stopTimer.unref();
        } catch {
            // Board may already be closing during shutdown.
        }
    }

    const server = createBoardServer(board, token, directory, reportingToken, {
        sessionControl,
        onScheduleChanged: armForceStopTimer,
    });
    server.once('close', () => {
        closed = true;
        if (stopTimer) clearTimeout(stopTimer);
        stopTimer = undefined;
        board.close();
    });
    server.listen(port, '127.0.0.1', () => {
        armForceStopTimer();
        const address = server.address();
        if (!address || typeof address === 'string') return;
        try {
            publishReportingAddress(file, address.port, reportingToken);
            server.once('close', () => {
                try {
                    removeReportingAddress(file, reportingToken);
                } catch {
                    // An address may have been replaced or removed by the host.
                }
            });
        } catch {
            console.error('Could not publish the reporting address.');
        }
    });
    return server;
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
        throw new Error('Start this extension from OpenChamber Desktop.');
    }

    process.umask(0o077);
    const server = startBoardService(directory, port, token);
    process.once('SIGTERM', () => server.close());
}
