import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('a relationship reads in both directions and invalidates stale drafts at either end', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const first = board.createTicket({ title: 'Finish preparation', lane_id: 'backlog' });
    const second = board.createTicket({ title: 'Start rollout', lane_id: 'waiting' });
    const blocker = board.updateTicket(first.key, {
        expected_row_version: first.row_version,
        links: [{ kind: 'blocks', key: second.key.replace(':', '-') }],
    });
    assert.deepEqual(blocker.links, [{ kind: 'blocks', key: second.key, title: 'Start rollout' }]);
    const blocked = board.getTicket(second.key);
    assert.deepEqual(blocked.links, [
        { kind: 'blocked_by', key: first.key, title: 'Finish preparation' },
    ]);
    assert.throws(
        () =>
            board.updateTicket(second.key, { expected_row_version: second.row_version, links: [] }),
        /changed since/,
    );
    const before = board.snapshot();
    assert.deepEqual(
        board.updateTicket(second.key, {
            expected_row_version: blocked.row_version,
            links: [{ kind: 'blocked_by', key: first.key }],
        }),
        blocked,
    );
    assert.deepEqual(board.snapshot(), before);
    board.updateTicket(second.key, { expected_row_version: blocked.row_version, links: [] });
    assert.deepEqual(board.getTicket(first.key).links, []);
    assert.throws(
        () =>
            board.updateTicket(first.key, {
                expected_row_version: blocker.row_version,
                links: blocker.links,
            }),
        /changed since/,
    );
});

test('an invalid CPK relationship rolls back the entire edit', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key } = board.createTicket({ title: 'Existing ticket', lane_id: 'review' });
    const ticket = board.getTicket(key);
    const snapshot = board.snapshot();
    for (const target of [key, 'CPK:999']) {
        assert.throws(
            () =>
                board.updateTicket(key, {
                    expected_row_version: ticket.row_version,
                    title: 'Uncommitted title',
                    links: [{ kind: 'related', key: target }],
                }),
            /itself|not found/,
        );
        assert.deepEqual(board.getTicket(key), ticket);
        assert.deepEqual(board.snapshot(), snapshot);
    }
});
