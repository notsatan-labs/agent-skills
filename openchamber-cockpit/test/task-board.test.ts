import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';
import { defer, startBoardHttp, tempCockpit } from './helpers.ts';

test('a Task ticket and its creation event survive reopening the database', (t) => {
    const { dbPath } = tempCockpit(t, 'task-board-');
    const board = openTaskBoard(dbPath);
    try {
        const empty = board.snapshot();
        assert.deepEqual(
            empty.lanes.map(({ name }) => name),
            ['Backlog', 'In progress', 'Waiting', 'Review'],
        );
        assert.deepEqual(board.createTicket({ title: 'Check handoff' }), {
            key: 'CPK:1',
            row_version: 1,
        });
        assert.equal(board.snapshot().revision, empty.revision + 1);
    } finally {
        board.close();
    }

    const reopened = openTaskBoard(dbPath);
    defer(t, () => reopened.close());
    assert.deepEqual(reopened.snapshot().tickets, [
        {
            key: 'CPK:1',
            title: 'Check handoff',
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
    const db = new DatabaseSync(dbPath, { readOnly: true });
    defer(t, () => db.close());
    assert.equal(
        db.prepare('SELECT kind FROM ticket_events WHERE ticket_id = 1').get()?.kind,
        'created',
    );
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('board cards summarize ticket metadata without exposing private details', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const ticket = board.createTicket({ title: 'Review rollout' });
    const blocker = board.createTicket({ title: 'Finish handoff' });
    board.updateTicket(ticket.key, {
        expected_row_version: ticket.row_version,
        links: [{ kind: 'blocked_by', key: blocker.key }],
    });
    board.attachAgentChat(ticket.key, 'ses_linked');
    assert.equal(board.attachAgentChat(ticket.key, 'ses_linked').attached, false);
    board.commentAction(ticket.key, { action: 'post', body_md: 'Published text' });
    board.draftComment(ticket.key, 'ses_author', { body_md: 'Private draft' });

    const card = board.snapshot().tickets[0];
    assert.equal(card.origin, 'manual');
    assert.equal(card.blocked_by, blocker.key);
    assert.equal(card.chat_availability, 'available');
    assert.equal(card.comment_count, 1);
    assert.equal(card.approval_needed, true);
    assert.doesNotMatch(
        JSON.stringify(card),
        /ses_linked|Published text|Private draft|pending_token/,
    );
});

test('ticket edits reject stale writes and retain the same CPK across archive and restore', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key } = board.createTicket({ title: 'Queue a handoff' });
    const original = board.getTicket('CPK-1');
    const edited = board.updateTicket(key, {
        title: 'Finish the handoff',
        body_md: 'Review the checklist.',
        lane_id: 'review',
        archived: true,
        resolved: true,
        expected_row_version: original.row_version,
    });
    assert.equal(edited.lane_id, 'review');
    assert.equal(edited.archived, true);
    assert.deepEqual(
        board.snapshot().archived.map(({ key }) => key),
        [key],
    );
    assert.throws(
        () =>
            board.updateTicket(key, {
                title: 'Overwritten',
                expected_row_version: original.row_version,
            }),
        /changed since/,
    );
    const restored = board.updateTicket(key, {
        archived: false,
        resolved: false,
        expected_row_version: edited.row_version,
    });
    assert.equal(restored.archived, false);
    assert.equal(board.snapshot().tickets[0].title, 'Finish the handoff');
});

test('tags and priority filter the Task board without reordering lanes', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const first = board.createTicket({
        title: 'Review rollout',
        tags: ['Release', ' release ', 'Operations'],
        priority_rank: 1,
    });
    const second = board.createTicket({ title: 'Other work', priority_rank: 3 });
    const ticket = board.getTicket(first.key);
    assert.deepEqual(
        ticket.tags.map(({ name }) => name),
        ['Operations', 'Release'],
    );
    const release = ticket.tags.find(({ name }) => name === 'Release');
    assert.ok(release);
    assert.deepEqual(
        board.snapshot({ tag_id: release.id }).tickets.map(({ key }) => key),
        [first.key],
    );
    const raised = board.updateTicket(first.key, {
        expected_row_version: first.row_version,
        priority_rank: 3,
    });
    assert.deepEqual(
        board.snapshot({ priority_rank: 3 }).tickets.map(({ key }) => key),
        [first.key, second.key],
    );
    assert.equal(
        board.updateTicket(first.key, {
            expected_row_version: raised.row_version,
            priority_rank: null,
        }).priority_rank,
        null,
    );
});

test('relationships read in both directions and reject invalid links atomically', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const first = board.createTicket({ title: 'Finish preparation' });
    const second = board.createTicket({ title: 'Start rollout' });
    board.updateTicket(first.key, {
        expected_row_version: first.row_version,
        links: [{ kind: 'blocks', key: second.key.replace(':', '-') }],
    });
    const blocked = board.getTicket(second.key);
    assert.deepEqual(blocked.links, [
        { kind: 'blocked_by', key: first.key, title: 'Finish preparation' },
    ]);
    assert.throws(
        () =>
            board.updateTicket(second.key, { expected_row_version: second.row_version, links: [] }),
        /changed since/,
    );
    for (const target of [second.key, 'CPK:999']) {
        assert.throws(
            () =>
                board.updateTicket(second.key, {
                    expected_row_version: blocked.row_version,
                    title: 'Uncommitted',
                    links: [{ kind: 'related', key: target }],
                }),
            /itself|not found/,
        );
    }
    assert.equal(board.getTicket(second.key).title, 'Start rollout');
});

test('linked work normalizes known URLs and rejects unsafe URLs atomically', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const url = 'https://github.com/sample/tools/pull/42';
    const source = { kind: 'pr', url, title: 'Review PR', context: 'sample/tools' };
    const { key, row_version } = board.createTicket({
        title: 'Review rollout',
        sources: [{ ...source, url: `${url}/?utm_source=board` }, source],
    });
    assert.deepEqual(board.getTicket(key).sources, [source]);
    assert.equal('sources' in board.snapshot().tickets[0], false);

    for (const bad of ['https://name:secret@example.test/browse/TEST-23', 'javascript:alert(1)']) {
        assert.throws(
            () =>
                board.updateTicket(key, {
                    title: 'Changed',
                    expected_row_version: row_version,
                    sources: [{ kind: 'jira', url: bad }],
                }),
            /HTTP or HTTPS URL/,
        );
    }
    assert.equal(board.getTicket(key).title, 'Review rollout');
});

test('soft-deleting a ticket retains the SQLite row while hiding it from board, links, blockers, and tags', async (t) => {
    const { dbPath } = tempCockpit(t, 'task-delete-');
    const board = openTaskBoard(dbPath);
    defer(t, () => board.close());
    const { origin } = await startBoardHttp(t, board);
    const blocker = board.createTicket({ title: 'Blocker', tags: ['OnlyOnBlocker'] });
    const target = board.createTicket({ title: 'Dependent' });
    board.updateTicket(target.key, {
        expected_row_version: target.row_version,
        links: [{ kind: 'blocked_by', key: blocker.key }],
    });
    const revBefore = board.snapshot().revision;
    assert.equal(
        board.snapshot().tickets.find((c) => c.key === target.key)?.blocked_by,
        blocker.key,
    );
    assert.equal(board.snapshot().tags.length, 1);

    const latestBlocker = board.getTicket(blocker.key);
    assert.equal(
        (
            await fetch(`${origin}/tickets/${blocker.key}`, {
                method: 'DELETE',
                headers: {
                    authorization: 'Bearer dashboard-fixture',
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ expected_row_version: blocker.row_version }),
            })
        ).status,
        409,
    );
    const delRes = await fetch(`${origin}/tickets/${blocker.key}`, {
        method: 'DELETE',
        headers: {
            authorization: 'Bearer dashboard-fixture',
            'content-type': 'application/json',
        },
        body: JSON.stringify({ expected_row_version: latestBlocker.row_version }),
    });
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { key: blocker.key, deleted: true });
    assert.throws(() => board.getTicket(blocker.key), { status: 404 });
    const snap = board.snapshot();
    assert.ok(snap.revision > revBefore);
    assert.deepEqual(
        snap.tickets.map((c) => c.key),
        [target.key],
    );
    assert.deepEqual(snap.archived, []);
    assert.deepEqual(snap.tags, []);
    assert.equal(snap.tickets[0].blocked_by, null);
    assert.deepEqual(board.getTicket(target.key).links, []);
    // Row is retained in SQLite with deleted_at set
    const db = new DatabaseSync(dbPath, { readOnly: true });
    defer(t, () => db.close());
    const row = db.prepare('SELECT deleted_at FROM ticket_placements WHERE ticket_id = 1').get();
    assert.equal(typeof row?.deleted_at, 'number');
});
