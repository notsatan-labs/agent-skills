import assert from 'node:assert/strict';
import test from 'node:test';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { openTaskBoard } from '../service/task-board.ts';
import {
    closeBoard,
    closeServer,
    defer,
    seedConfirmedCoverage,
    startBoardHttp,
    startFakeDesktop,
    tempCockpit,
} from './helpers.ts';

test('cancelling a future window reconciles a lost disable reply and leaves unrelated tasks intact', async (t) => {
    const { root, directory, dbPath } = tempCockpit(t, 'coverage-cancel-');
    let now = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => now);
    let board = openTaskBoard(dbPath, { now: () => new Date(now) });
    defer(t, () => closeBoard(board));
    const id = 'd788b558-1cc6-4be4-b871-ac018153c2a7';
    const window = seedConfirmedCoverage(
        board,
        id,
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
            model: 'sample/model',
            promptDigest: launcherPromptDigest('hi'),
        },
    );
    const [first, second] = window.shifts;
    const ownedTask = {
        id: 'launcher-1',
        name: first.launcher_name,
        enabled: true,
        schedule: { kind: 'once', date: '2027-01-01', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'hi', providerID: 'sample', modelID: 'model' },
        state: { nextRunAt: first.starts_at as number | null, lastStatus: 'idle' },
    };
    const missedTask = {
        ...structuredClone(ownedTask),
        id: 'launcher-2',
        name: second.launcher_name,
        schedule: { ...ownedTask.schedule, date: '2027-01-02' },
        state: { nextRunAt: second.starts_at as number | null },
    };
    const otherTask = { ...structuredClone(ownedTask), id: 'unrelated', name: 'Unrelated task' };

    let toggles = 0;
    let hideDisabled = true;
    await startFakeDesktop(t, root, async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const { action } = JSON.parse(body);
        if (action === 'schedule.list') {
            const tasks = [otherTask, missedTask];
            if (ownedTask.enabled || !hideDisabled) tasks.push(ownedTask);
            res.end(JSON.stringify({ tasks }));
        } else {
            toggles++;
            ownedTask.enabled = false;
            ownedTask.state.nextRunAt = null;
            req.socket.destroy();
        }
    });

    let http = await startBoardHttp(t, board, { directory });
    const headers = {
        authorization: 'Bearer dashboard-fixture',
        'content-type': 'application/json',
    };
    const cancel = () =>
        fetch(`${http.origin}/coverage/${id}/cancel`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ expected_revision: 1 }),
        });
    const disable = (occurrence: number) =>
        fetch(`${http.origin}/coverage/${id}/shifts/${occurrence}/disable`, {
            method: 'POST',
            headers,
        });

    assert.equal((await cancel()).status, 200);
    assert.equal((await disable(1)).status, 503);
    assert.equal(toggles, 1);

    await closeServer(http.server);
    board.close();
    board = openTaskBoard(dbPath, { now: () => new Date(now) });
    http = await startBoardHttp(t, board, { directory });
    hideDisabled = false;
    assert.equal((await disable(1)).status, 200);

    now = second.starts_at + 20_000;
    missedTask.state.nextRunAt = null;
    const final = await disable(2);
    assert.equal(final.status, 200);
    const saved = await final.json();
    assert.ok(saved.cancelled_at);
    assert.ok(saved.shifts[1].missed_at);
    assert.equal(toggles, 1);
    assert.equal(otherTask.enabled, true);
});
