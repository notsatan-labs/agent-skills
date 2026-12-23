import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('the loopback service authenticates and commits only valid tickets', async (t) => {
    const board = openTaskBoard(':memory:');
    const server = createBoardServer(board, 'test-token', undefined, 'reporting-token');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
        board.close();
    });

    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const headers = { authorization: 'Bearer test-token', 'content-type': 'application/json' };
    assert.equal((await fetch(`${origin}/health`)).status, 401);
    assert.equal(
        (await fetch(`${origin}/health`, { headers: { authorization: 'Bearer wrong' } })).status,
        401,
    );
    assert.equal((await fetch(`${origin}/health`, { headers })).status, 200);
    assert.equal((await fetch(`${origin}//`, { headers })).status, 400);
    assert.equal((await fetch(`${origin}/coverage/current`)).status, 401);
    assert.equal(
        (
            await fetch(`${origin}/coverage/current`, {
                headers: { authorization: 'Bearer reporting-token' },
            })
        ).status,
        403,
    );
    const coverage = await fetch(`${origin}/coverage/current`, { headers });
    assert.equal(coverage.status, 200);
    assert.deepEqual(await coverage.json(), { revision: 0, window: null });

    const empty = await (await fetch(`${origin}/task-board`, { headers })).json();
    const create = (ticket: { title: string }) =>
        fetch(`${origin}/tickets`, {
            method: 'POST',
            headers,
            body: JSON.stringify(ticket),
        });
    assert.equal((await create({ title: ' ' })).status, 400);
    assert.deepEqual(await (await fetch(`${origin}/task-board`, { headers })).json(), empty);

    const created = await create({ title: 'Connect the panel' });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { key: 'CPK:1', row_version: 1 });
    const snapshot = await (await fetch(`${origin}/task-board`, { headers })).json();
    assert.equal(snapshot.revision, empty.revision + 1);
    assert.deepEqual(snapshot.tickets, [
        {
            key: 'CPK:1',
            title: 'Connect the panel',
            lane_id: 'backlog',
            resolved: false,
            sprint_ids: [],
            tags: [],
            priority_rank: null,
            approval_needed: false,
            origin: 'manual',
            comment_count: 0,
            chat_availability: null,
            blocked_by: null,
        },
    ]);

    const detail = await fetch(`${origin}/tickets/CPK-1`, { headers });
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).key, 'CPK:1');
    const edit = await fetch(`${origin}/tickets/CPK%3A1`, {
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
    const invalidLaneName = await fetch(`${origin}/lanes/review`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: '\0Review' }),
    });
    assert.equal(invalidLaneName.status, 400);
    const invalidSprint = await fetch(`${origin}/sprints`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            name: 'Invalid sprint',
            starts_on: '2027-02-29',
            ends_on: '2027-03-09',
            timezone: 'UTC',
        }),
    });
    assert.equal(invalidSprint.status, 400);
    const sprint = await fetch(`${origin}/sprints`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            name: 'March sprint',
            starts_on: '2027-03-01',
            ends_on: '2027-03-14',
            timezone: 'UTC',
        }),
    });
    assert.equal(sprint.status, 201);
    const { id } = await sprint.json();
    const assigned = await fetch(`${origin}/tickets/CPK-1`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ expected_row_version: 2, sprint_id: id }),
    });
    assert.equal(assigned.status, 200);
    const filtered = await fetch(`${origin}/task-board?sprint_id=${id}&priority_rank=3`, {
        headers,
    });
    assert.deepEqual(
        (await filtered.json()).tickets.map(({ key }: { key: string }) => key),
        ['CPK:1'],
    );
    const differentPriority = await fetch(`${origin}/task-board?priority_rank=1`, { headers });
    assert.deepEqual((await differentPriority.json()).tickets, []);
    assert.equal((await fetch(`${origin}/task-board?priority_rank=4`, { headers })).status, 400);

    const fullTicket = await fetch(`${origin}/tickets`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            title: '字'.repeat(200),
            body_md: '字'.repeat(8000),
            tags: Array.from({ length: 12 }, (_, index) => `${index}字`.padEnd(40, '字')),
            sources: Array.from({ length: 12 }, (_, index) => ({
                kind: 'jira',
                url: `https://tracker.example.test/browse/TEST-${index}?q=`.padEnd(2048, 'a'),
                title: '字'.repeat(200),
                context: '字'.repeat(160),
            })),
        }),
    });
    assert.equal(fullTicket.status, 201);

    const report = await fetch(`${origin}/on-call/reports`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'A report', report_status: 'fyi' }),
    });
    assert.equal(report.status, 201);
    const savedReport = await report.json();
    assert.equal(savedReport.key, 'CPK:3');
    const backlog = await fetch(`${origin}/on-call-board?bucket=backlog&limit=1`, { headers });
    const page = await backlog.json();
    assert.equal(page.total, 1);
    assert.equal(page.tickets[0].activity_at, savedReport.created_at);
    assert.deepEqual(
        page.tickets.map(({ key }: { key: string }) => key),
        [savedReport.key],
    );
    assert.equal((await fetch(`${origin}/tickets/${savedReport.key}`, { headers })).status, 404);
    assert.equal((await fetch(`${origin}/on-call/reports/CPK-1`, { headers })).status, 404);
});
