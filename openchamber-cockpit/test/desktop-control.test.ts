import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import {
    createCoverageLauncher,
    deleteCoverageLauncher,
    moveCoverageLauncher,
} from '../service/desktop-control.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { listenServer, startBoardHttp, startFakeDesktop, tempCockpit } from './helpers.ts';

test('desktop-control creates, moves, deletes (with toggle fallback), and rediscovers moved ports', async (t) => {
    const { root, directory } = tempCockpit(t, 'desktop-control-');
    const startsAt = Date.parse('2027-01-01T09:00Z');
    const movedTo = Date.parse('2027-01-02T10:00Z');
    t.mock.method(Date, 'now', () => startsAt - 60 * 60_000);

    const actions: string[] = [];
    let failDelete = false;
    const right = await listenServer(
        t,
        createServer(async (req, res) => {
            let text = '';
            for await (const chunk of req) text += chunk;
            const { action } = JSON.parse(text);
            actions.push(action);
            if (action === 'schedule.status') {
                res.end(
                    JSON.stringify({
                        enabledScheduledTasksCount: 1,
                        runningScheduledTasksCount: 0,
                    }),
                );
            } else if (action === 'schedule.create') {
                res.end(
                    JSON.stringify({ task: { id: 'owned-task', enabled: true }, created: true }),
                );
            } else if (action === 'schedule.update') {
                res.end(JSON.stringify({ task: { id: 'owned-task' }, updated: true }));
            } else if (action === 'schedule.delete') {
                if (failDelete) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ error: 'Delete failed' }));
                    return;
                }
                res.end(JSON.stringify({ deleted: true, tasks: [] }));
            } else if (action === 'schedule.toggle') {
                res.end(
                    JSON.stringify({ task: { id: 'owned-task', enabled: false }, enabled: false }),
                );
            }
        }),
    );

    // First listener dies after rewriting settings.json -> port rediscovery
    await startFakeDesktop(t, root, (req) => {
        writeFileSync(
            join(root, 'settings.json'),
            JSON.stringify({ desktopLocalPort: right.port }),
        );
        req.socket.destroy();
    });

    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { origin } = await startBoardHttp(t, board, { directory });
    const status = await fetch(`${origin}/coverage/native`, {
        headers: { authorization: 'Bearer dashboard-fixture' },
    });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { available: true });

    const taskId = await createCoverageLauncher(directory, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        prompt: 'hi',
        name: 'On-Call launcher · test:1',
        startsAt,
    });
    assert.equal(taskId, 'owned-task');
    await moveCoverageLauncher(directory, 'openchamber:chats', taskId, movedTo);
    await deleteCoverageLauncher(directory, 'openchamber:chats', taskId);
    failDelete = true;
    await deleteCoverageLauncher(directory, 'openchamber:chats', taskId);
    assert.deepEqual(actions, [
        'schedule.status',
        'schedule.create',
        'schedule.update',
        'schedule.delete',
        'schedule.delete',
        'schedule.toggle',
    ]);

    await assert.rejects(
        createCoverageLauncher(directory, {
            projectId: 'other:project',
            model: 'fixture/model',
            prompt: 'hi',
            name: 'On-Call launcher · bad:1',
            startsAt,
        }),
        { status: 409 },
    );
});
