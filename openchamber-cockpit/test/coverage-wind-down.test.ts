import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBoardServer, startBoardService } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

const scheduledEnd = Date.parse('2027-01-01T17:00Z');
const requestedAt = Date.parse('2027-01-01T13:40Z');
const exactMessage =
    'End this On-Call shift now. Stop starting new work. Ask every agent you spawned for this shift to wind down its own agents, tasks, and processes recursively. Stop this shift’s recurring checks and waits, save any completed findings, and then stop yourself.';
const port = (server: Server) => (server.address() as AddressInfo).port;
const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()));

test('back-to-back shifts require ending the active shift before cancelling the window', (t) => {
    let clock = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    t.after(() => board.close());
    const window = board.reserveCoverage(
        '54cf42d3-fda0-4ddf-b2aa-b31b3b098418',
        {
            mode: 'business_hours',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-02',
            ends_at_time: '17:00',
        },
        { projectId: 'openchamber:chats', model: 'fixture/model', promptDigest: 'a'.repeat(64) },
    );
    const [first, next] = window.shifts;
    for (const shift of window.shifts) {
        board.claimCoverageLauncher(shift.id);
        board.confirmCoverageLauncher(shift.id, {
            taskId: `launcher-${shift.id}`,
            nextRunAt: shift.starts_at,
        });
    }
    clock = requestedAt;
    board.registerCoverageLead(first.id, `launcher-${first.id}`, 'ses_fixture-lead');
    const revision = board.reserveCoverageEdit(window.id, window.revision, {
        mode: 'continuous',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '17:00',
        ends_on: '2027-01-01',
        ends_at_time: '18:00',
    });
    const move = board.getCoverageEdit(window.id)?.actions[0];
    assert.equal(move?.kind, 'move');
    assert.equal(board.claimCoverageEditAction(window.id, revision, move.id), true);
    board.confirmCoverageEditLauncher(window.id, revision, move.id, {
        taskId: `launcher-${next.id}`,
        nextRunAt: scheduledEnd,
    });
    assert.equal(board.publishCoverageEdit(window.id, revision), true);

    assert.throws(() => board.reserveWindDown(window.id, first.id, revision, true), {
        status: 409,
    });
    assert.equal(board.getCoverage(window.id).cancellation_requested_at, null);
    assert.equal(board.readWindDown(window.id, first.id).requested_at, null);

    board.reserveWindDown(window.id, first.id, revision);
    board.finishWindDown(window.id, first.id, requestedAt, 'accepted');
    assert.equal(board.reserveWindDown(window.id, first.id, revision, true).send, null);
    const upcoming = board
        .getCoverage(window.id)
        .shifts.find(({ starts_at }) => starts_at === scheduledEnd);
    assert.ok(upcoming?.native_task_id);
    assert.equal(board.claimDisable(upcoming.id, upcoming.native_task_id), true);
});

for (const [scenario, outcome, cancelWindow, attach] of [
    ['accepted', 'accepted', false, false],
    ['failed', 'failed', false, false],
    ['unconfirmed', 'unconfirmed', false, false],
    ['cancel', 'accepted', true, false],
    ['cancel-lost', 'unconfirmed', true, false],
    ['attach-accepted', 'accepted', true, true],
    ['attach-failed', 'failed', true, true],
    ['expired-attach', 'accepted', true, true],
] as const) {
    test(`one-shot wind-down keeps ${scenario} durable across restart`, async (t) => {
        const scratch = mkdtempSync(join(tmpdir(), 'wind-down-'));
        const directory = join(scratch, 'guest-data', 'cockpit');
        mkdirSync(directory, { recursive: true });
        const file = join(directory, 'cockpit.sqlite');
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T08:00Z') });
        let board = openTaskBoard(file);
        const window = board.reserveCoverage(
            '54cf42d3-fda0-4ddf-b2aa-b31b3b098418',
            {
                mode: 'business_hours',
                date_range: true,
                timezone: 'UTC',
                starts_on: '2027-01-01',
                starts_at_time: '09:00',
                ends_on: '2027-01-02',
                ends_at_time: '17:00',
            },
            {
                projectId: 'openchamber:chats',
                model: 'fixture/model',
                promptDigest: 'a'.repeat(64),
            },
        );
        for (const shift of window.shifts) {
            board.claimCoverageLauncher(shift.id);
            board.confirmCoverageLauncher(shift.id, {
                taskId: `launcher-${shift.id}`,
                nextRunAt: shift.starts_at,
            });
        }
        const [first, next] = window.shifts;
        t.mock.timers.setTime(requestedAt);
        const lead = 'ses_fixture-lead';
        board.registerCoverageLead(first.id, `launcher-${first.id}`, lead);
        board.resetFleetCards(lead, first.id);
        board.registerFleetWorker(lead, 'ses_fixture-worker', 'Fixture worker');

        async function startPreview() {
            const service = createBoardServer(board, 'dashboard-fixture', directory);
            service.listen(0, '127.0.0.1');
            await once(service, 'listening');
            return service;
        }
        async function start() {
            const service = startBoardService(directory, 0, 'dashboard-fixture');
            await once(service, 'listening');
            return service;
        }
        let service = await startPreview();
        const verified = new WeakSet<Socket>();
        const sends: { verified: boolean; body: unknown }[] = [];
        let cancellationAtSend: number | null = null;
        let activeAtSend = false;
        const desktop = createServer(async (request, response) => {
            if (request.url === '/api/guests/cockpit/service/request') {
                verified.add(request.socket);
                const health = await fetch(`http://127.0.0.1:${port(service)}/health`, {
                    headers: { authorization: 'Bearer dashboard-fixture' },
                });
                response.end(JSON.stringify({ status: health.status, body: await health.text() }));
                return;
            }
            if (request.url !== '/api/openchamber/control') {
                response.writeHead(404).end();
                return;
            }
            let text = '';
            for await (const chunk of request) text += chunk;
            sends.push({ verified: verified.has(request.socket), body: JSON.parse(text) });
            cancellationAtSend = board.getCoverage(window.id).cancellation_requested_at;
            activeAtSend = !board.fleetSnapshot().off_shift;
            if (outcome === 'unconfirmed') request.socket.destroy();
            else
                response.end(
                    JSON.stringify({
                        sessionId: lead,
                        promptDispatched: outcome === 'accepted',
                        dispatchedAsCommand: false,
                    }),
                );
        });
        desktop.listen(0, '127.0.0.1');
        t.after(async () => {
            await Promise.all([close(desktop), close(service)]);
            board.close();
            rmSync(scratch, { recursive: true, force: true });
        });
        await once(desktop, 'listening');
        writeFileSync(
            join(scratch, 'settings.json'),
            JSON.stringify({ desktopLocalPort: port(desktop) }),
        );

        const request = (method: 'POST' | 'GET', revision = window.revision) =>
            fetch(
                `http://127.0.0.1:${port(service)}/coverage/${window.id}/shifts/${first.id}/wind-down`,
                {
                    method,
                    headers: {
                        authorization: 'Bearer dashboard-fixture',
                        'content-type': 'application/json',
                    },
                    body:
                        method === 'POST'
                            ? JSON.stringify({ expected_revision: revision })
                            : undefined,
                },
            );
        assert.equal((await request('POST')).status, 503);
        assert.deepEqual(sends, []);
        await close(service);
        service = await start();
        assert.equal((await request('POST', window.revision + 1)).status, 409);
        const cancel = () =>
            fetch(`http://127.0.0.1:${port(service)}/coverage/${window.id}/cancel`, {
                method: 'POST',
                headers: {
                    authorization: 'Bearer dashboard-fixture',
                    'content-type': 'application/json',
                },
                body: JSON.stringify({
                    expected_revision: window.revision,
                    active_shift_id: first.id,
                }),
            });
        if (attach) {
            assert.equal((await request('POST')).status, 200);
            if (outcome === 'failed')
                assert.equal(board.windDownControl(window.id, true)?.can_cancel, true);
        }
        if (scenario === 'expired-attach') {
            t.mock.timers.setTime(next.ends_at);
            assert.equal((await cancel()).status, 409);
            assert.equal(board.getCoverage(window.id).cancellation_requested_at, null);
            assert.equal(sends.length, 1);
            return;
        }
        const responses = await Promise.all(
            cancelWindow ? [cancel(), cancel()] : [request('POST'), request('POST')],
        );
        assert.ok(responses.every((response) => response.ok));
        await close(service);
        board.close();
        board = openTaskBoard(file);
        service = await start();
        for (const method of ['GET', 'POST'] as const) {
            const saved = await request(method);
            assert.equal(saved.status, 200);
            assert.deepEqual(await saved.json(), {
                shift_id: first.id,
                requested_at: requestedAt,
                delivery: outcome,
            });
        }
        assert.deepEqual(sends, [
            {
                verified: true,
                body: {
                    action: 'session.send',
                    input: {
                        sessionId: lead,
                        projectId: 'openchamber:chats',
                        prompt: exactMessage,
                    },
                },
            },
        ]);
        const shifts = board.coverageDisplay().window?.shifts;
        assert.equal(shifts?.[0].ends_at, outcome === 'accepted' ? requestedAt : scheduledEnd);
        assert.equal(board.getCoverage(window.id).shifts[0].ends_at, scheduledEnd);
        assert.equal(shifts?.[1].starts_at, next.starts_at);
        assert.equal(board.fleetSnapshot().off_shift, outcome === 'accepted');
        assert.equal(board.fleetSnapshot().workers[0].status, 'running');
        assert.equal(activeAtSend, true);
        if (cancelWindow) {
            assert.equal(cancellationAtSend, attach ? null : requestedAt);
            assert.deepEqual(
                board.pendingCoverage(false).cancellations.map(({ id }) => id),
                [window.id],
            );
            const pending = board.getCoverage(window.id);
            assert.equal(pending.cancellation_requested_at, requestedAt);
            assert.equal(pending.cancelled_at, null);
            if (outcome !== 'accepted') {
                const prematureDisable = await fetch(
                    `http://127.0.0.1:${port(service)}/coverage/${window.id}/shifts/${next.occurrence}/disable`,
                    {
                        method: 'POST',
                        headers: { authorization: 'Bearer dashboard-fixture' },
                    },
                );
                assert.equal(prematureDisable.status, 409);
                assert.equal(sends.length, 1);
                assert.throws(() => board.reserveCancellation(window.id, window.revision), {
                    status: 409,
                });
                t.mock.timers.setTime(scheduledEnd);
                board.reserveCancellation(window.id, window.revision);
                assert.equal(board.cancellationAwaitingWindDown(window.id, window.revision), false);
            }
        } else if (outcome === 'accepted') {
            const revision = board.reserveCoverageEdit(window.id, window.revision, {
                mode: 'continuous',
                date_range: true,
                timezone: 'UTC',
                starts_on: '2027-01-01',
                starts_at_time: '15:00',
                ends_on: '2027-01-01',
                ends_at_time: '18:00',
            });
            const move = board.getCoverageEdit(window.id)?.actions[0];
            assert.equal(move?.kind, 'move');
            const newStart = Date.parse('2027-01-01T15:00Z');
            assert.equal(board.claimCoverageEditAction(window.id, revision, move.id), true);
            board.confirmCoverageEditLauncher(window.id, revision, move.id, {
                taskId: `launcher-${next.id}`,
                nextRunAt: newStart,
            });
            assert.equal(board.publishCoverageEdit(window.id, revision), true);
            assert.equal(board.coverageDisplay().window?.shifts[0].ends_at, requestedAt);
            assert.equal(board.coverageDisplay().window?.shifts[1].starts_at, newStart);
            board.reserveCancellation(window.id, revision);
            assert.equal(board.getCoverage(window.id).cancellation_requested_at, requestedAt);
        } else {
            assert.throws(() => board.reserveCancellation(window.id, window.revision), {
                status: 409,
            });
        }
    });
}
