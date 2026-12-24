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
        let text = '';
        for await (const chunk of req) text += chunk;
        const { action, input } = JSON.parse(text);
        if (action === 'schedule.list') {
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
        JSON.stringify({ desktopLocalPort: (desktop.address() as AddressInfo).port }),
    );
    const claim = () => {
        claims++;
    };
    await assert.rejects(
        moveCoverageLauncher(directory, launcher, 'another-task', movedTo, claim),
        { status: 409 },
    );
    assert.equal(claims, 0);
    now = startsAt - 10_000;
    await assert.rejects(moveCoverageLauncher(directory, launcher, task.id, movedTo, claim), {
        status: 400,
    });
    assert.equal(claims, 0);
    assert.equal(updates, 0);
    now = startsAt - 60 * 60_000;
    await assert.rejects(moveCoverageLauncher(directory, launcher, task.id, movedTo, claim), {
        status: 503,
    });
    assert.equal(updates, 1);
    hideReadback = false;
    assert.deepEqual(await moveCoverageLauncher(directory, launcher, task.id, movedTo), {
        taskId: task.id,
        nextRunAt: movedTo,
    });
    assert.equal(updates, 1);
});

test('coverage rediscovers a moved Desktop listener from settings.json', async (t) => {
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
    const right = await listen(
        createServer((_req, res) => {
            res.end(
                JSON.stringify({ enabledScheduledTasksCount: 0, runningScheduledTasksCount: 0 }),
            );
        }),
    );
    const settings = join(root, 'settings.json');
    const former = await listen(
        createServer((req) => {
            writeFileSync(settings, JSON.stringify({ desktopLocalPort: right }));
            req.socket.destroy();
        }),
    );
    writeFileSync(settings, JSON.stringify({ desktopLocalPort: former }));
    const reply = await fetch(`${origin}/coverage/native`, { headers });
    assert.equal(reply.status, 200);
    assert.deepEqual(await reply.json(), { available: true });
});

test('a one-shot launcher is confirmed by native readback without retrying creation', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-launcher-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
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
        | 'duplicate' = 'accepted';
    t.mock.method(Date, 'now', () => launcher.startsAt - 120_000);
    const actions: string[] = [];
    const settings = join(root, 'settings.json');
    let readbackPort: number;
    const handle: RequestListener = async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const message = JSON.parse(text);
        actions.push(message.action);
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
            const id =
                outcome === 'wrong-id'
                    ? 'different-task'
                    : outcome === 'missing-id'
                      ? undefined
                      : task.id;
            res.end(JSON.stringify({ task: { ...task, id }, created: true }));
            return;
        }
        if (outcome === 'lost-and-no-readback') {
            res.writeHead(503);
            res.end();
            return;
        }
        const tasks = [task];
        if (outcome === 'duplicate') tasks.push({ ...task, id: 'other-owned-task' });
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
        'duplicate',
    ] as const) {
        actions.length = 0;
        writeFileSync(settings, JSON.stringify({ desktopLocalPort: port }));
        const result = scheduleCoverageLauncher(directory, launcher);
        if (outcome === 'accepted' || outcome === 'lost') {
            assert.deepEqual(await result, { taskId: 'owned-task', nextRunAt: launcher.startsAt });
        } else if (outcome === 'rejected') {
            await assert.rejects(result, { status: 404 });
        } else {
            await assert.rejects(result, /could not confirm/i, outcome);
        }
        const expected =
            outcome === 'rejected' ? ['schedule.create'] : ['schedule.create', 'schedule.list'];
        assert.deepEqual(actions, expected, outcome);
    }
    actions.length = 0;
    await assert.rejects(
        scheduleCoverageLauncher(directory, { ...launcher, projectId: 'other:project' }),
        { status: 409 },
    );
    assert.deepEqual(actions, []);
});
