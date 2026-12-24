import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import {
    launcherPromptDigest,
    moveCoverageLauncher,
    scheduleCoverageLauncher,
} from '../service/desktop-control.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { listenServer, startBoardHttp, startFakeDesktop, tempCockpit } from './helpers.ts';

test('moving a launcher reconciles a lost reply by readback', async (t) => {
    const { root, directory } = tempCockpit(t, 'coverage-move-');
    const startsAt = Date.parse('2027-01-01T09:00Z');
    const movedTo = Date.parse('2027-01-02T10:00Z');
    t.mock.method(Date, 'now', () => startsAt - 60 * 60_000);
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
    let updates = 0;
    let hideReadback = false;
    await startFakeDesktop(t, root, async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const { action, input } = JSON.parse(text);
        if (action === 'schedule.list') {
            res.end(JSON.stringify({ tasks: hideReadback ? [] : [task] }));
        } else {
            updates++;
            task.schedule = { ...task.schedule, date: input.once, time: input.time };
            task.state.nextRunAt = movedTo;
            hideReadback = true;
            req.socket.destroy();
        }
    });

    await assert.rejects(
        moveCoverageLauncher(directory, launcher, 'another-task', movedTo, () => {}),
        { status: 409 },
    );
    await assert.rejects(
        moveCoverageLauncher(directory, launcher, task.id, movedTo, () => {}),
        {
            status: 503,
        },
    );
    assert.equal(updates, 1);
    hideReadback = false;
    assert.deepEqual(await moveCoverageLauncher(directory, launcher, task.id, movedTo), {
        taskId: task.id,
        nextRunAt: movedTo,
    });
    assert.equal(updates, 1);
});

test('coverage rediscovers a moved Desktop listener from settings.json', async (t) => {
    const { root, directory } = tempCockpit(t, 'coverage-desktop-');
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { origin } = await startBoardHttp(t, board, { directory });
    const right = await listenServer(
        t,
        createServer((_req, res) => {
            res.end(
                JSON.stringify({ enabledScheduledTasksCount: 0, runningScheduledTasksCount: 0 }),
            );
        }),
    );
    await startFakeDesktop(t, root, (req) => {
        writeFileSync(
            join(root, 'settings.json'),
            JSON.stringify({ desktopLocalPort: right.port }),
        );
        req.socket.destroy();
    });
    const reply = await fetch(`${origin}/coverage/native`, {
        headers: { authorization: 'Bearer dashboard-fixture' },
    });
    assert.equal(reply.status, 200);
    assert.deepEqual(await reply.json(), { available: true });
});

test('a one-shot launcher confirms by readback, rejects mismatches, and blocks non-Chats projects', async (t) => {
    const { root, directory } = tempCockpit(t, 'coverage-launcher-');
    const launcher = {
        name: 'On-Call launcher · test-reservation',
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        prompt: 'hi',
        startsAt: Math.ceil((Date.now() + 180_000) / 60_000) * 60_000,
    };
    t.mock.method(Date, 'now', () => launcher.startsAt - 120_000);
    let outcome: 'accepted' | 'lost' | 'rejected' | 'wrong-id' | 'duplicate' = 'accepted';
    const settings = join(root, 'settings.json');
    let readbackPort = 0;
    const handle: RequestListener = async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const { action } = JSON.parse(text);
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
            state: { nextRunAt: launcher.startsAt },
        };
        if (action === 'schedule.create') {
            if (outcome === 'lost') {
                writeFileSync(settings, JSON.stringify({ desktopLocalPort: readbackPort }));
                req.socket.destroy();
                return;
            }
            if (outcome === 'rejected') {
                res.writeHead(404);
                res.end(JSON.stringify({ error: 'Project not found' }));
                return;
            }
            res.end(
                JSON.stringify({
                    task: { ...task, id: outcome === 'wrong-id' ? 'other' : task.id },
                    created: true,
                }),
            );
            return;
        }
        const tasks = outcome === 'duplicate' ? [task, { ...task, id: 'dup' }] : [task];
        res.end(JSON.stringify({ tasks }));
    };
    const primary = await listenServer(t, createServer(handle));
    readbackPort = (await listenServer(t, createServer(handle))).port;

    for (outcome of ['accepted', 'lost', 'rejected', 'wrong-id', 'duplicate'] as const) {
        writeFileSync(settings, JSON.stringify({ desktopLocalPort: primary.port }));
        const result = scheduleCoverageLauncher(directory, launcher);
        if (outcome === 'accepted' || outcome === 'lost') {
            assert.deepEqual(await result, { taskId: 'owned-task', nextRunAt: launcher.startsAt });
        } else if (outcome === 'rejected') {
            await assert.rejects(result, { status: 404 });
        } else {
            await assert.rejects(result, /could not confirm/i);
        }
    }
    await assert.rejects(
        scheduleCoverageLauncher(directory, { ...launcher, projectId: 'other:project' }),
        { status: 409 },
    );
});
