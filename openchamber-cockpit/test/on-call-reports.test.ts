import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('On-Call reports share CPK IDs and keep their placement through ordinary edits', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const task = board.createTicket({ title: 'Personal work', lane_id: 'waiting' });
    const created = board.createReport({
        title: 'Watch handoff',
        body_md: 'First observation',
        report_status: 'fyi',
    });
    assert.equal(task.key, 'CPK:1');
    assert.equal(created.key, 'CPK:2');
    assert.equal(created.bucket, 'backlog');
    assert.throws(() => board.getTicket(created.key), /Task ticket not found/);
    assert.throws(() => board.getReport(task.key), /report not found/i);

    const reported = board.updateReport(created.key, {
        expected_detail_revision: created.detail_revision,
        body_md: 'Updated observation',
        report_status: 'action_required',
    });
    assert.equal(reported.bucket, 'backlog');
    assert.deepEqual(board.onCallSnapshot({ bucket: 'attention' }).tickets, []);
    const promoted = board.updateReport('CPK-2', {
        expected_detail_revision: reported.detail_revision,
        bucket: 'attention',
    });
    assert.equal(promoted.key, created.key);
    assert.equal(promoted.body_md, 'Updated observation');
    assert.equal(board.onCallSnapshot({ bucket: 'attention' }).tickets[0].key, created.key);
    assert.throws(
        () =>
            board.updateReport(promoted.key, {
                expected_detail_revision: reported.detail_revision,
                title: 'Stale edit',
            }),
        /changed since/,
    );
    assert.throws(
        () =>
            board.updateReport(task.key, {
                expected_detail_revision: 1,
                title: 'Fleet edit',
            }),
        /report not found/i,
    );
    assert.equal(board.getTicket(task.key).title, 'Personal work');
    assert.equal(board.snapshot().revision, 1);
});

test('On-Call paging keeps each report in its bucket and rejects a stale cursor', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const first = board.createReport({ title: 'First', report_status: 'fyi' });
    const second = board.createReport({ title: 'Second', report_status: 'action_required' });
    const page = board.onCallSnapshot({ bucket: 'backlog', limit: 1 });
    assert.deepEqual(
        page.tickets.map(({ key }) => key),
        [first.key],
    );
    assert.ok(page.next_cursor);
    assert.deepEqual(
        board
            .onCallSnapshot({ bucket: 'backlog', cursor: page.next_cursor, limit: 1 })
            .tickets.map(({ key }) => key),
        [second.key],
    );
    board.updateReport(second.key, {
        expected_detail_revision: second.detail_revision,
        bucket: 'attention',
    });
    assert.throws(
        () => board.onCallSnapshot({ bucket: 'backlog', cursor: page.next_cursor }),
        /refresh/i,
    );
});
