import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';
import { defer, startBoardHttp, startFakeDesktop, tempCockpit } from './helpers.ts';

test('single-call coverage create, in-place edit, end-shift, and cancel work end-to-end', async (t) => {
    const { root, directory, dbPath } = tempCockpit(t, 'coverage-lifecycle-');
    let now = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => now);
    writeFileSync(
        join(directory, 'coverage-launcher.json'),
        JSON.stringify({
            projectId: 'openchamber:chats',
            model: 'fixture/model',
            prompt: 'Start shift.',
        }),
    );

    const actions: { action: string; input: Record<string, unknown> }[] = [];
    let nextId = 1;
    await startFakeDesktop(t, root, async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const payload = JSON.parse(text);
        actions.push(payload);
        if (payload.action === 'schedule.create') {
            res.end(
                JSON.stringify({ task: { id: `task-${nextId++}`, enabled: true }, created: true }),
            );
        } else if (payload.action === 'schedule.update') {
            res.end(JSON.stringify({ task: { id: payload.input.taskId }, updated: true }));
        } else if (payload.action === 'schedule.delete') {
            res.end(JSON.stringify({ deleted: true, tasks: [] }));
        } else if (payload.action === 'session.send') {
            res.end(JSON.stringify({ sessionId: payload.input.sessionId, promptDispatched: true }));
        }
    });

    const board = openTaskBoard(dbPath, { now: () => new Date(now) });
    defer(t, () => board.close());
    const { origin } = await startBoardHttp(t, board, { directory });
    const headers = {
        authorization: 'Bearer dashboard-fixture',
        'content-type': 'application/json',
    };

    // Create 2-day window in one call
    const draft = {
        mode: 'business_hours',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    };
    assert.equal(
        (
            await fetch(`${origin}/coverage`, {
                method: 'POST',
                headers: { ...headers, authorization: 'Bearer reporting-fixture' },
                body: JSON.stringify(draft),
            })
        ).status,
        403,
    );
    const createdRes = await fetch(`${origin}/coverage`, {
        method: 'POST',
        headers,
        body: JSON.stringify(draft),
    });
    assert.equal(createdRes.status, 200);
    const created = await createdRes.json();
    assert.equal(created.shifts.length, 2);
    assert.deepEqual(
        created.shifts.map((s: { native_task_id: string }) => s.native_task_id),
        ['task-1', 'task-2'],
    );

    // Move to Day 1 active (10:00) and register Lead; edit future shifts to extend to Day 3
    now = Date.parse('2027-01-01T10:00Z');
    board.registerCoverageLead(created.shifts[0].id, 'task-1', 'ses_lead-one');
    const editedRes = await fetch(`${origin}/coverage/${created.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
            ...draft,
            starts_on: '2027-01-02',
            ends_on: '2027-01-03',
            expected_revision: created.revision,
        }),
    });
    assert.equal(editedRes.status, 200);
    const edited = await editedRes.json();
    assert.equal(edited.revision, 2);
    // Active shift 1 stayed untouched, shift 2 kept, shift 3 created
    assert.equal(edited.shifts.length, 3);
    assert.equal(board.coverageDisplay().window?.shifts.length, 3);

    // End today's shift now: sends wind-down once, dims fleet, keeps future shifts
    const endedRes = await fetch(`${origin}/coverage/${created.id}/end-shift`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ shift_id: created.shifts[0].id }),
    });
    assert.equal(endedRes.status, 200);
    assert.equal(actions.filter((a) => a.action === 'session.send').length, 1);
    assert.equal(board.coverageDisplay().window?.shifts[0].ends_at, now);

    // Cancel coverage window: deletes future tasks (task-2, task-3) without double-sending wind-down
    const cancelRes = await fetch(`${origin}/coverage/${created.id}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ expected_revision: edited.revision }),
    });
    assert.equal(cancelRes.status, 200);
    assert.ok((await cancelRes.json()).cancelled_at);
    assert.equal(board.coverageDisplay().window, null);
    assert.equal(actions.filter((a) => a.action === 'session.send').length, 1);
    assert.deepEqual(
        actions.filter((a) => a.action === 'schedule.delete').map((a) => a.input.taskId),
        ['task-2', 'task-3'],
    );
});

test('partial create failure rolls back already-created Desktop tasks cleanly', async (t) => {
    const { root, directory } = tempCockpit(t, 'coverage-rollback-');
    const now = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => now);
    writeFileSync(
        join(directory, 'coverage-launcher.json'),
        JSON.stringify({
            projectId: 'openchamber:chats',
            model: 'fixture/model',
            prompt: 'Start.',
        }),
    );
    const deleted: string[] = [];
    let creates = 0;
    await startFakeDesktop(t, root, async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const { action, input } = JSON.parse(text);
        if (action === 'schedule.create') {
            creates++;
            if (creates === 2) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: 'Boom' }));
                return;
            }
            res.end(JSON.stringify({ task: { id: 'task-1', enabled: true }, created: true }));
        } else if (action === 'schedule.delete') {
            deleted.push(input.taskId);
            res.end(JSON.stringify({ deleted: true, tasks: [] }));
        }
    });
    const board = openTaskBoard(':memory:', { now: () => new Date(now) });
    t.after(() => board.close());
    const { origin } = await startBoardHttp(t, board, { directory });
    const res = await fetch(`${origin}/coverage`, {
        method: 'POST',
        headers: { authorization: 'Bearer dashboard-fixture', 'content-type': 'application/json' },
        body: JSON.stringify({
            mode: 'business_hours',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-02',
            ends_at_time: '17:00',
        }),
    });
    assert.equal(res.status, 503);
    assert.deepEqual(deleted, ['task-1']);
    assert.equal(board.coverageDisplay().window, null);
});
