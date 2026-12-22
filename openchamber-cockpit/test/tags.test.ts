import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('ticket tags share normalized labels and filter the Task board', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const tagged = board.createTicket({
        title: 'Review the rollout',
        lane_id: 'review',
        tags: ['Release', ' release ', 'Operations'],
    });
    const untagged = board.createTicket({ title: 'Other work', lane_id: 'backlog' });
    const ticket = board.getTicket(tagged.key);
    assert.deepEqual(
        ticket.tags.map(({ name }) => name),
        ['Operations', 'Release'],
    );
    const release = ticket.tags.find(({ name }) => name === 'Release');
    assert.ok(release);
    assert.deepEqual(
        board.snapshot({ tag_id: release.id }).tickets.map(({ key }) => key),
        [tagged.key],
    );

    const result = board.updateTicket(untagged.key, {
        expected_row_version: untagged.row_version,
        tags: ['RELEASE'],
    });
    assert.deepEqual(result.tags, [release]);
    assert.deepEqual(
        board
            .snapshot({ tag_id: release.id })
            .tickets.map(({ key }) => key)
            .sort(),
        [tagged.key, untagged.key],
    );
    const beforeNoOp = board.snapshot();
    const unchanged = board.updateTicket(untagged.key, {
        expected_row_version: result.row_version,
        tags: ['release', 'RELEASE'],
    });
    assert.deepEqual(unchanged, result);
    assert.deepEqual(board.snapshot(), beforeNoOp);
});

test('a rejected tag update does not change the ticket or its board revision', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key, row_version } = board.createTicket({
        title: 'Prepare the handoff',
        lane_id: 'waiting',
        tags: ['Handoff'],
    });
    const before = board.snapshot();
    assert.throws(
        () =>
            board.updateTicket(key, {
                expected_row_version: row_version,
                title: 'Unexpected change',
                tags: [''],
            }),
        /tag/i,
    );
    assert.deepEqual(board.snapshot(), before);
    assert.equal(board.getTicket(key).row_version, row_version);
});
