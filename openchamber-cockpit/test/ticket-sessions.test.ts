import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('unlinking an existing chat preserves its captured sources and ticket fields', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const chat = { session_ref: 'ses_fixture', availability: 'available' };
    const { key } = board.createTicket({
        title: 'Follow up',
        body_md: 'Check the handoff.',
        lane_id: 'waiting',
        priority_rank: 3,
        sessions: [chat, chat],
        sources: [{ kind: 'jira', url: 'https://tracker.example.test/browse/TEST-23' }],
    });
    const linked = board.getTicket(key);
    assert.deepEqual(linked.sessions, [chat]);
    assert.equal('sessions' in board.snapshot().tickets[0], false);

    const unavailable = board.updateTicket(key, {
        expected_row_version: linked.row_version,
        sessions: [{ ...chat, availability: 'unavailable' }],
    });
    assert.equal(unavailable.sessions[0].availability, 'unavailable');
    const unlinked = board.updateTicket(key, {
        expected_row_version: unavailable.row_version,
        sessions: [],
    });
    assert.deepEqual(unlinked.sessions, []);
    assert.deepEqual(unlinked.sources, linked.sources);
    assert.equal(unlinked.body_md, linked.body_md);
    assert.equal(unlinked.priority_rank, linked.priority_rank);
    assert.deepEqual(unlinked.activity[0].changed_fields, ['sessions']);
});

test('an invalid attachment cannot change the ticket or its board revision', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key } = board.createTicket({ title: 'Original', lane_id: 'backlog' });
    const ticket = board.getTicket(key);
    const snapshot = board.snapshot();
    assert.throws(
        () =>
            board.updateTicket(key, {
                expected_row_version: ticket.row_version,
                title: 'Changed',
                sessions: [{ session_ref: 'ses_bad\nref', availability: 'available' }],
            }),
        /chat reference/i,
    );
    assert.deepEqual(board.getTicket(key), ticket);
    assert.deepEqual(board.snapshot(), snapshot);
});
