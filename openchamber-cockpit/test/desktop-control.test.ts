import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
    launcherPromptDigest,
    moveCoverageLauncher,
    scheduleCoverageLauncher,
} from '../service/desktop-control.ts';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('moving a launcher uses its saved ID and reconciles a lost reply by readback', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-move-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    const chats = join(root, 'chats');
    const storageId = `path_${Buffer.from(chats.replaceAll('\\', '/')).toString('base64url')}`;
    const startsAt = Date.parse('2027-01-01T09:00Z');
    const movedTo = Date.parse('2027-01-02T10:00Z');
    let now = startsAt - 60 * 60_000;
    t.mock.method(Date, 'now', () => now);
    const launcher = {
        name: 'On-Call launcher · move fixture',
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
        startsAt,
    };
    const task = {
        id: 'owned-task',
        name: launcher.name,
        enabled: true,
        schedule: { kind: 'once', date: '2027-01-01', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'hi', providerID: 'fixture', modelID: 'model' },
        state: { nextRunAt: startsAt },
    };
    let claims = 0;
    let updates = 0;
    let hideReadback = false;
    const desktop = createServer(async (req, res) => {
        if (req.url === '/api/guests/cockpit/service/request') {
            res.end(
                JSON.stringify({ status: 200, body: JSON.stringify({ instance_id: 'fixture' }) }),
            );
            return;
        }
        if (req.url === `/api/projects/${storageId}/identity`) {
            res.end(JSON.stringify({ projectId: storageId, identity: null }));
            return;
        }
        let text = '';
        for await (const chunk of req) text += chunk;
        const { action, input } = JSON.parse(text);
        if (action === 'projects.list') {
            res.end(JSON.stringify({ projects: [{ id: launcher.projectId, path: chats }] }));
        } else if (action === 'schedule.list') {
            res.end(JSON.stringify({ tasks: hideReadback ? [] : [task] }));
        } else {
            assert.equal(action, 'schedule.update');
            assert.equal(claims, 1);
            assert.deepEqual(input, {
                projectId: launcher.projectId,
                taskId: task.id,
                once: '2027-01-02',
                time: '10:00',
                timezone: 'UTC',
            });
            updates++;
            task.schedule = { ...task.schedule, date: input.once, time: input.time };
            task.state.nextRunAt = movedTo;
            hideReadback = true;
            req.socket.destroy();
        }
    });
    desktop.listen(0, '127.0.0.1');
    await once(desktop, 'listening');
    t.after(async () => {
        await new Promise<void>((resolve) => desktop.close(() => resolve()));
        rmSync(root, { recursive: true, force: true });
    });
    writeFileSync(
        join(root, 'settings.json'),
        JSON.stringify({
            desktopLocalPort: (desktop.address() as AddressInfo).port,
        }),
    );
    const claim = () => {
        claims++;
    };
    await assert.rejects(
        moveCoverageLauncher(directory, 'fixture', launcher, 'another-task', movedTo, claim),
        { status: 409 },
    );
    assert.equal(claims, 0);
    now = startsAt - 10_000;
    await assert.rejects(
        moveCoverageLauncher(directory, 'fixture', launcher, task.id, movedTo, claim),
        { status: 400 },
    );
    assert.equal(claims, 0);
    assert.equal(updates, 0);
    now = startsAt - 60 * 60_000;
    await assert.rejects(
        moveCoverageLauncher(directory, 'fixture', launcher, task.id, movedTo, claim),
        { status: 503 },
    );
    assert.equal(updates, 1);
    hideReadback = false;
    assert.deepEqual(await moveCoverageLauncher(directory, 'fixture', launcher, task.id, movedTo), {
        taskId: task.id,
        nextRunAt: movedTo,
    });
    assert.equal(updates, 1);
});

test('coverage verifies Desktop identity, accepts a port override, and rediscovers a moved listener', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-desktop-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    const board = openTaskBoard(':memory:');
    const server = createBoardServer(board, 'dashboard-fixture', directory);
    const activeServers: Server[] = [];
    t.after(async () => {
        await Promise.all(
            activeServers.map(
                (active) => new Promise<void>((resolve) => active.close(() => resolve())),
            ),
        );
        board.close();
        rmSync(root, { recursive: true, force: true });
    });
    async function listen(active: Server) {
        activeServers.push(active);
        active.listen(0, '127.0.0.1');
        await once(active, 'listening');
        return (active.address() as AddressInfo).port;
    }
    const origin = `http://127.0.0.1:${await listen(server)}`;
    const headers = { authorization: 'Bearer dashboard-fixture' };
    const health = await (await fetch(`${origin}/health`, { headers })).json();
    async function scheduler() {
        return fetch(`${origin}/coverage/native`, { headers });
    }
    let wrongControls = 0;
    const wrong = await listen(
        createServer((req, res) => {
            if (req.url === '/api/openchamber/control') wrongControls++;
            res.end(
                JSON.stringify({
                    status: 200,
                    body: JSON.stringify({ ok: true, instance_id: 'another-service' }),
                }),
            );
        }),
    );
    const settings = join(root, 'settings.json');
    writeFileSync(settings, JSON.stringify({ desktopLocalPort: wrong }));
    assert.equal((await scheduler()).status, 503);
    assert.equal(wrongControls, 0);

    const actions: unknown[] = [];
    let closeAfterProbe = false;
    const right = await listen(
        createServer(async (req, res) => {
            let text = '';
            for await (const chunk of req) text += chunk;
            actions.push([req.url, JSON.parse(text)]);
            if (req.url === '/api/guests/cockpit/service/request') {
                if (closeAfterProbe) res.setHeader('Connection', 'close');
                res.end(JSON.stringify({ status: 200, body: JSON.stringify(health) }));
            } else {
                res.end(
                    JSON.stringify({
                        enabledScheduledTasksCount: 0,
                        runningScheduledTasksCount: 0,
                    }),
                );
            }
        }),
    );
    const override = join(directory, 'desktop-control.json');
    writeFileSync(override, JSON.stringify({ port: right }));
    assert.deepEqual(await (await scheduler()).json(), { available: true });
    assert.deepEqual(actions, [
        ['/api/guests/cockpit/service/request', { method: 'GET', path: '/health' }],
        ['/api/openchamber/control', { action: 'schedule.status', input: {} }],
    ]);
    rmSync(override);
    const former = await listen(
        createServer((req) => {
            writeFileSync(settings, JSON.stringify({ desktopLocalPort: right }));
            req.socket.destroy();
        }),
    );
    writeFileSync(settings, JSON.stringify({ desktopLocalPort: former }));
    assert.deepEqual(await (await scheduler()).json(), { available: true });
    assert.equal(actions.length, 4);
    closeAfterProbe = true;
    assert.equal((await scheduler()).status, 503);
    assert.equal(actions.length, 5);
});

test('a one-shot launcher is confirmed by native readback without retrying creation', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-launcher-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    const chats = join(root, 'chats');
    const chatsStorageId = `path_${Buffer.from(chats.replaceAll('\\', '/')).toString('base64url')}`;
    const launcher = {
        name: 'On-Call launcher · test-reservation',
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        prompt: 'hi',
        startsAt: Math.ceil((Date.now() + 180_000) / 60_000) * 60_000,
    };
    let outcome:
        | 'accepted'
        | 'lost'
        | 'lost-and-no-readback'
        | 'wrong-id'
        | 'wrong-time'
        | 'missing-id'
        | 'rejected'
        | 'unrecognized-client-error'
        | 'duplicate'
        | 'unexpected-execution'
        | 'large-list'
        | 'registered-chats'
        | 'indexed-chats'
        | 'missing-chats'
        | 'closed-after-identity'
        | 'too-late-after-probe' = 'accepted';
    const clock = t.mock.method(Date, 'now', () => launcher.startsAt - 120_000);
    let probeSocket: unknown;
    const actions: string[] = [];
    const settings = join(root, 'settings.json');
    let readbackPort: number;
    const handle: RequestListener = async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const message = text ? JSON.parse(text) : null;
        if (req.url === '/api/guests/cockpit/service/request') {
            probeSocket = req.socket;
            if (outcome === 'too-late-after-probe')
                clock.mock.mockImplementation(() => launcher.startsAt - 3000);
            res.end(
                JSON.stringify({ status: 200, body: JSON.stringify({ instance_id: 'fixture' }) }),
            );
            return;
        }
        assert.equal(req.socket, probeSocket);
        if (req.method === 'GET' && req.url === `/api/projects/${chatsStorageId}/identity`) {
            actions.push('identity');
            if (outcome === 'closed-after-identity') res.setHeader('Connection', 'close');
            res.end(
                JSON.stringify({
                    projectId: chatsStorageId,
                    identity:
                        outcome === 'indexed-chats'
                            ? { id: 'git_0123456789abcdef0123456789abcdef', kind: 'git' }
                            : null,
                    sharedWith: [],
                }),
            );
            return;
        }
        assert.equal(req.url, '/api/openchamber/control');
        actions.push(message.action);
        if (message.action === 'projects.list') {
            assert.deepEqual(message.input, {});
            const projects =
                outcome === 'missing-chats'
                    ? []
                    : [{ id: launcher.projectId, path: chats, label: 'Chats' }];
            if (outcome === 'registered-chats')
                projects.unshift({ id: chatsStorageId, path: chats, label: 'Registered fixture' });
            res.end(JSON.stringify({ projects }));
            return;
        }
        const date = new Date(launcher.startsAt).toISOString();
        const task = {
            id: 'owned-task',
            name: launcher.name,
            enabled: true,
            schedule: {
                kind: 'once',
                date: date.slice(0, 10),
                time: date.slice(11, 16),
                timezone: 'UTC',
            },
            execution: { prompt: launcher.prompt, providerID: 'fixture', modelID: 'model' },
            state: { nextRunAt: launcher.startsAt + (outcome === 'wrong-time' ? 60_000 : 0) },
        };
        if (message.action === 'schedule.create') {
            assert.deepEqual(message.input, {
                name: launcher.name,
                projectId: launcher.projectId,
                model: launcher.model,
                prompt: launcher.prompt,
                once: task.schedule.date,
                time: task.schedule.time,
                timezone: 'UTC',
                permissionAutoAccept: false,
            });
            if (outcome === 'lost' || outcome === 'lost-and-no-readback') {
                writeFileSync(settings, JSON.stringify({ desktopLocalPort: readbackPort }));
                req.socket.destroy();
                return;
            }
            if (outcome === 'rejected') {
                res.writeHead(404);
                res.end(JSON.stringify({ error: 'Project not found' }));
                return;
            }
            if (outcome === 'unrecognized-client-error') {
                res.writeHead(409);
                res.end(JSON.stringify({ error: 'Could not finalize the schedule' }));
                return;
            }
            const id =
                outcome === 'wrong-id'
                    ? 'different-task'
                    : outcome === 'missing-id'
                      ? undefined
                      : task.id;
            const written = { ...task, id };
            res.end(JSON.stringify({ task: written, created: true }));
            return;
        }
        assert.equal(message.action, 'schedule.list');
        assert.deepEqual(message.input, { projectId: launcher.projectId });
        if (outcome === 'unrecognized-client-error' || outcome === 'closed-after-identity') {
            res.end(JSON.stringify({ tasks: [] }));
            return;
        }
        if (outcome === 'lost-and-no-readback') {
            res.writeHead(503);
            res.end();
            return;
        }
        if (outcome === 'unexpected-execution')
            Object.assign(task.execution, { goalEnabled: true });
        const tasks = [task];
        if (outcome === 'duplicate') tasks.push({ ...task, id: 'other-owned-task' });
        if (outcome === 'large-list')
            tasks.push(
                ...Array.from({ length: 7 }, (_, i) => ({
                    ...task,
                    name: `other task ${i}`,
                    execution: { ...task.execution, prompt: 'x'.repeat(20_000) },
                })),
            );
        res.end(JSON.stringify({ tasks }));
    };
    const desktop = createServer(handle);
    const replacement = createServer(handle);
    desktop.listen(0, '127.0.0.1');
    replacement.listen(0, '127.0.0.1');
    await Promise.all([once(desktop, 'listening'), once(replacement, 'listening')]);
    const port = (desktop.address() as AddressInfo).port;
    readbackPort = (replacement.address() as AddressInfo).port;
    t.after(async () => {
        await Promise.all(
            [desktop, replacement].map(
                (server) => new Promise<void>((resolve) => server.close(() => resolve())),
            ),
        );
        rmSync(root, { recursive: true, force: true });
    });
    for (outcome of [
        'accepted',
        'lost',
        'lost-and-no-readback',
        'wrong-id',
        'wrong-time',
        'missing-id',
        'rejected',
        'unrecognized-client-error',
        'duplicate',
        'unexpected-execution',
        'large-list',
    ] as const) {
        actions.length = 0;
        writeFileSync(settings, JSON.stringify({ desktopLocalPort: port }));
        const result = scheduleCoverageLauncher(directory, 'fixture', launcher);
        if (outcome === 'accepted' || outcome === 'lost' || outcome === 'large-list') {
            assert.deepEqual(
                await result,
                {
                    taskId: 'owned-task',
                    nextRunAt: launcher.startsAt,
                },
                outcome,
            );
        } else if (outcome === 'rejected') {
            await assert.rejects(result, { status: 404 });
        } else {
            await assert.rejects(result, /could not confirm/i, outcome);
        }
        const actionsBeforeCreate = ['projects.list', 'identity', 'schedule.create'];
        if (outcome !== 'rejected') actionsBeforeCreate.push('schedule.list');
        assert.deepEqual(actions, actionsBeforeCreate, outcome);
    }
    outcome = 'too-late-after-probe';
    actions.length = 0;
    await assert.rejects(scheduleCoverageLauncher(directory, 'fixture', launcher), { status: 400 });
    assert.ok(!actions.includes('schedule.create'));

    clock.mock.mockImplementation(() => launcher.startsAt - 120_000);
    for (outcome of ['registered-chats', 'indexed-chats', 'missing-chats'] as const) {
        actions.length = 0;
        await assert.rejects(scheduleCoverageLauncher(directory, 'fixture', launcher), {
            status: 409,
        });
        assert.ok(!actions.includes('schedule.create'), outcome);
    }
    actions.length = 0;
    await assert.rejects(
        scheduleCoverageLauncher(directory, 'fixture', { ...launcher, projectId: chatsStorageId }),
        { status: 409 },
    );
    assert.deepEqual(actions, []);

    outcome = 'closed-after-identity';
    let claims = 0;
    const persistence = {
        claim: () => {
            claims++;
        },
        acknowledge() {},
    };
    await assert.rejects(scheduleCoverageLauncher(directory, 'fixture', launcher, persistence), {
        status: 503,
    });
    assert.equal(claims, 0);
    assert.deepEqual(actions, ['projects.list', 'identity']);
    actions.length = 0;
    outcome = 'accepted';
    await scheduleCoverageLauncher(directory, 'fixture', launcher, persistence);
    assert.equal(claims, 1);
    assert.deepEqual(actions, ['projects.list', 'identity', 'schedule.create', 'schedule.list']);
    actions.length = 0;

    outcome = 'accepted';
    for (const invalid of [
        { projectId: ' ' },
        { name: ' name ' },
        { name: 'n'.repeat(81) },
        { prompt: ' hi ' },
        { model: 'provider/ model' },
    ]) {
        await assert.rejects(
            scheduleCoverageLauncher(directory, 'fixture', { ...launcher, ...invalid }),
            { status: 400 },
        );
        assert.deepEqual(actions, []);
    }
    actions.length = 0;
    await assert.rejects(
        scheduleCoverageLauncher(directory, 'different-installation', launcher),
        /does not identify/,
    );
    assert.deepEqual(actions, []);
});
