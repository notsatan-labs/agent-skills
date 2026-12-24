import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

async function listen(server: Server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return (server.address() as AddressInfo).port;
}

test('cancelling a future window reconciles a lost disable reply by saved task ID', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-cancel-'));
    const directory = join(root, 'guest-data', 'cockpit');
    const chats = join(root, 'chats');
    const storageId = `path_${Buffer.from(chats.replaceAll('\\', '/')).toString('base64url')}`;
    mkdirSync(directory, { recursive: true });
    const database = join(directory, 'cockpit.sqlite');
    const requestTime = Date.parse('2027-01-01T08:00Z');
    let now = requestTime;
    t.mock.method(Date, 'now', () => now);
    let board = openTaskBoard(database, { now: () => new Date(now) });
    const id = 'd788b558-1cc6-4be4-b871-ac018153c2a7';
    const projectId = 'openchamber:chats';
    const window = board.reserveCoverage(
        id,
        {
            mode: 'business_hours',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-03',
            ends_at_time: '17:00',
        },
        { projectId, model: 'sample/model', promptDigest: launcherPromptDigest('hi') },
    );
    const shift = window.shifts[0];
    const ownedTask = {
        id: 'owned-task',
        name: `On-Call launcher · ${id}:1:1`,
        enabled: true,
        schedule: { kind: 'once', date: '2027-01-01', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'hi', providerID: 'sample', modelID: 'model' },
        state: { nextRunAt: shift.starts_at as number | null, lastStatus: 'idle' },
    };
    const otherTask = {
        ...structuredClone(ownedTask),
        id: 'unrelated-task',
        name: 'Unrelated task',
    };
    const missedShift = window.shifts[2];
    const missedTask = {
        ...structuredClone(ownedTask),
        id: 'missed-task',
        name: `On-Call launcher · ${id}:1:3`,
        schedule: { ...ownedTask.schedule, date: '2027-01-03' },
        state: { nextRunAt: missedShift.starts_at as number | null },
    };
    board.claimCoverageLauncher(shift.id);
    board.confirmCoverageLauncher(shift.id, { taskId: ownedTask.id, nextRunAt: shift.starts_at });
    board.claimCoverageLauncher(missedShift.id);
    board.confirmCoverageLauncher(missedShift.id, {
        taskId: missedTask.id,
        nextRunAt: missedShift.starts_at,
    });
    let service = createBoardServer(board, 'dashboard-fixture', directory, 'reporter-fixture', {
        allowCoverageWrites: true,
    });
    let origin = `http://127.0.0.1:${await listen(service)}`;
    const headers = {
        authorization: 'Bearer dashboard-fixture',
        'content-type': 'application/json',
    };
    const writes: unknown[] = [];
    let hideDisabled = true;
    const desktop = createServer(async (request, response) => {
        if (request.url === '/api/guests/cockpit/service/request') {
            const health = await fetch(`${origin}/health`, { headers });
            response.end(JSON.stringify({ status: health.status, body: await health.text() }));
            return;
        }
        if (request.method === 'GET' && request.url === `/api/projects/${storageId}/identity`) {
            response.end(JSON.stringify({ projectId: storageId, identity: null, sharedWith: [] }));
            return;
        }
        let body = '';
        for await (const chunk of request) body += chunk;
        const { action, input } = JSON.parse(body);
        if (action === 'projects.list') {
            response.end(
                JSON.stringify({ projects: [{ id: projectId, path: chats, label: 'Chats' }] }),
            );
        } else if (action === 'schedule.list') {
            const tasks = [otherTask, missedTask];
            if (ownedTask.enabled || !hideDisabled) tasks.push(ownedTask);
            response.end(JSON.stringify({ tasks }));
        } else {
            writes.push({ action, input });
            assert.equal(action, 'schedule.toggle');
            assert.deepEqual(input, { projectId, taskId: ownedTask.id, disabled: true });
            ownedTask.enabled = false;
            ownedTask.state.nextRunAt = null;
            request.socket.destroy();
        }
    });
    writeFileSync(
        join(root, 'settings.json'),
        JSON.stringify({ desktopLocalPort: await listen(desktop) }),
    );
    t.after(async () => {
        await Promise.all(
            [service, desktop].map(
                (server) => new Promise<void>((done) => server.close(() => done())),
            ),
        );
        board.close();
        rmSync(root, { recursive: true, force: true });
    });

    function cancel(authorization = headers.authorization, revision = 1) {
        return fetch(`${origin}/coverage/${id}/cancel`, {
            method: 'POST',
            headers: { ...headers, authorization },
            body: JSON.stringify({ expected_revision: revision }),
        });
    }
    function disable(occurrence = 1) {
        return fetch(`${origin}/coverage/${id}/shifts/${occurrence}/disable`, {
            method: 'POST',
            headers,
        });
    }
    async function pendingCancellations() {
        const response = await fetch(`${origin}/coverage/pending`, { headers });
        assert.equal(response.status, 200);
        return (await response.json()).cancellations.map((pending: { id: string }) => pending.id);
    }
    assert.equal((await cancel('Bearer reporter-fixture')).status, 403);
    assert.equal((await cancel(headers.authorization, 2)).status, 409);
    now = window.ends_at + 1;
    assert.equal((await cancel()).status, 409);
    assert.equal(board.getCoverage(id).cancellation_requested_at, null);
    now = shift.starts_at - 10_000;
    assert.equal((await cancel()).status, 409);
    assert.equal(board.getCoverage(id).cancellation_requested_at, null);
    now = shift.starts_at + 60_000;
    assert.equal((await cancel()).status, 409);
    assert.equal(board.getCoverage(id).cancellation_requested_at, null);
    now = requestTime;
    assert.deepEqual(writes, []);
    const reserved = await cancel();
    assert.equal(reserved.status, 200);
    assert.equal((await reserved.json()).cancellation_requested_at, now);
    assert.deepEqual(writes, []);
    assert.equal(board.claimCoverageLauncher(window.shifts[1].id), false);

    ownedTask.execution.prompt = 'Changed outside the dashboard';
    assert.equal((await disable()).status, 409);
    assert.equal(board.getCoverage(id).shifts[0].disable_attempted_at, null);
    assert.deepEqual(writes, []);
    ownedTask.execution.prompt = 'hi';
    ownedTask.state.lastStatus = 'running';
    assert.equal((await disable()).status, 409);
    assert.equal(board.getCoverage(id).shifts[0].disable_attempted_at, null);
    ownedTask.state.lastStatus = 'idle';
    const replies = await Promise.all([disable(), disable()]);
    assert.ok(replies.some(({ status }) => status === 503));
    assert.equal(board.getCoverage(id).cancelled_at, null);
    assert.equal(board.coverageDisplay().window?.id, id);
    assert.deepEqual(await pendingCancellations(), [id]);
    assert.equal(writes.length, 1);

    await new Promise<void>((done) => service.close(() => done()));
    board.close();
    board = openTaskBoard(database, { now: () => new Date(now) });
    service = createBoardServer(board, 'dashboard-fixture', directory, 'reporter-fixture');
    origin = `http://127.0.0.1:${await listen(service)}`;
    hideDisabled = false;
    assert.equal(board.getCoverage(id).shifts[0].disable_attempted_at, now);
    const recovered = await disable();
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).cancelled_at, null);
    const nextId = 'fc26777d-7572-4ab8-aa7c-ae36a9f2dfaf';
    const nextWindow = board.reserveCoverage(
        nextId,
        { ...window, starts_on: '2027-01-04', ends_on: '2027-01-04' },
        { projectId, model: 'sample/model', promptDigest: launcherPromptDigest('hi') },
    );
    const nextShift = nextWindow.shifts[0];
    board.claimCoverageLauncher(nextShift.id);
    board.confirmCoverageLauncher(nextShift.id, {
        taskId: 'next-window-task',
        nextRunAt: nextShift.starts_at,
    });
    board.reserveCancellation(nextId, 1);
    assert.deepEqual(await pendingCancellations(), [id, nextId]);
    now = missedShift.starts_at + 20_000;
    missedTask.state.nextRunAt = null;
    const missed = await disable(3);
    assert.equal(missed.status, 200);
    const saved = await missed.json();
    assert.equal(saved.shifts[2].missed_at, now);
    assert.equal(saved.shifts[2].disabled_at, null);
    assert.equal(saved.shifts[2].native_task_id, missedTask.id);
    const cancelled = await disable();
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).cancelled_at, now);
    assert.equal((await cancel()).status, 200);
    assert.equal(writes.length, 1);
    assert.equal(otherTask.enabled, true);
    assert.equal(otherTask.state.nextRunAt, shift.starts_at);
    assert.equal(board.getCoverage(id).shifts[0].native_task_id, ownedTask.id);
    assert.equal(board.coverageDisplay().window?.id, nextId);
    assert.deepEqual(await pendingCancellations(), [nextId]);
});
