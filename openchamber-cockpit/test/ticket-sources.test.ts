import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('linked work normalizes known URLs and leaves the board snapshot compact', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const url = 'https://github.com/sample/tools/pull/42';
    const source = { kind: 'pr', url, title: 'Review the rollout', context: 'sample/tools' };
    const { key } = board.createTicket({
        title: 'Review rollout',
        lane_id: 'review',
        sources: [{ ...source, url: `${url}/?utm_source=board` }, source],
    });
    const ticket = board.getTicket(key);
    assert.deepEqual(ticket.sources, [source]);
    assert.equal('sources' in board.snapshot().tickets[0], false);

    const before = board.snapshot();
    assert.deepEqual(
        board.updateTicket(key, {
            expected_row_version: ticket.row_version,
            sources: [{ ...source, url: `${url}?utm_source=elsewhere` }],
        }),
        ticket,
    );
    assert.deepEqual(board.snapshot(), before);

    const updated = board.updateTicket(key, {
        expected_row_version: ticket.row_version,
        sources: [{ ...source, title: 'Review updated rollout' }],
    });
    assert.deepEqual(updated.activity[0].changed_fields, ['sources']);
    assert.equal(updated.sources[0].title, 'Review updated rollout');
    assert.throws(
        () => board.updateTicket(key, { expected_row_version: ticket.row_version, sources: [] }),
        /changed since/,
    );
    assert.deepEqual(
        board.updateTicket(key, { expected_row_version: updated.row_version, sources: [] }).sources,
        [],
    );
});

test('an unsafe linked work URL rejects the entire ticket edit', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key } = board.createTicket({ title: 'Original', lane_id: 'backlog' });
    const ticket = board.getTicket(key);
    const snapshot = board.snapshot();

    for (const url of ['https://name:secret@example.test/browse/TEST-23', 'javascript:alert(1)']) {
        assert.throws(
            () =>
                board.updateTicket(key, {
                    title: 'Changed',
                    expected_row_version: ticket.row_version,
                    tags: ['Pending'],
                    sources: [{ kind: 'jira', url }],
                }),
            /HTTP or HTTPS URL/,
        );
        assert.deepEqual(board.getTicket(key), ticket);
        assert.deepEqual(board.snapshot(), snapshot);
    }
});

test('normalizing a source removes tracking without rewriting meaningful query text', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const url = 'https://tracker.example.test/browse/TEST-23?tag=a%20b&flag&raw=~';
    const { key } = board.createTicket({
        title: 'Keep query text',
        lane_id: 'waiting',
        sources: [
            { kind: 'jira', url },
            { kind: 'jira', url: `${url}&utm_source=panel` },
        ],
    });
    assert.deepEqual(
        board.getTicket(key).sources.map((source) => source.url),
        [url],
    );
});
