import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';
import { startBoardHttp } from './helpers.ts';

test('the loopback service authenticates and isolates Task and On-Call routes', async (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { origin } = await startBoardHttp(t, board);
    const headers = {
        authorization: 'Bearer dashboard-fixture',
        'content-type': 'application/json',
    };

    assert.equal((await fetch(`${origin}/health`)).status, 401);
    assert.equal((await fetch(`${origin}/health`, { headers })).status, 200);
    assert.equal(
        (
            await fetch(`${origin}/coverage/current`, {
                headers: { authorization: 'Bearer reporting-fixture' },
            })
        ).status,
        403,
    );

    const bad = await fetch(`${origin}/tickets`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: ' ' }),
    });
    assert.equal(bad.status, 400);

    const created = await fetch(`${origin}/tickets`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Connect the panel' }),
    });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { key: 'CPK:1', row_version: 1 });

    const edit = await fetch(`${origin}/tickets/CPK-1`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ expected_row_version: 1, lane_id: 'review', priority_rank: 3 }),
    });
    assert.equal(edit.status, 200);
    assert.equal((await edit.json()).lane_id, 'review');

    const stale = await fetch(`${origin}/tickets/CPK-1`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ expected_row_version: 1, lane_id: 'waiting' }),
    });
    assert.equal(stale.status, 409);

    const report = await fetch(`${origin}/on-call/reports`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'A report', report_status: 'fyi' }),
    });
    assert.equal(report.status, 201);
    const saved = await report.json();
    assert.equal(saved.key, 'CPK:2');
    assert.equal((await fetch(`${origin}/tickets/${saved.key}`, { headers })).status, 404);
    assert.equal((await fetch(`${origin}/on-call/reports/CPK-1`, { headers })).status, 404);
});
