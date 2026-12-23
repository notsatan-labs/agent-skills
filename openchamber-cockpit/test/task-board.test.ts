import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('a Task ticket and its creation event survive reopening the database', () => {
    const directory = mkdtempSync(join(tmpdir(), 'task-board-'));
    const path = join(directory, 'board.sqlite');
    try {
        const board = openTaskBoard(path);
        try {
            const empty = board.snapshot();
            assert.deepEqual(
                empty.lanes.map(({ name }) => name),
                ['Backlog', 'In progress', 'Waiting', 'Review'],
            );
            assert.deepEqual(empty.tickets, []);
            assert.deepEqual(board.createTicket({ title: 'Check handoff' }), {
                key: 'CPK:1',
                row_version: 1,
            });
            assert.equal(board.snapshot().revision, empty.revision + 1);
        } finally {
            board.close();
        }

        const reopened = openTaskBoard(path);
        try {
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
        } finally {
            reopened.close();
        }

        const database = new DatabaseSync(path, { readOnly: true });
        try {
            assert.equal(
                database.prepare('SELECT kind FROM ticket_events WHERE ticket_id = 1').get()?.kind,
                'created',
            );
            assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
        } finally {
            database.close();
        }
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('board cards summarize stored ticket metadata without exposing private details', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const ticket = board.createTicket({ title: 'Review rollout' });
    const blocker = board.createTicket({ title: 'Finish handoff' });
    board.updateTicket(ticket.key, {
        expected_row_version: ticket.row_version,
        links: [{ kind: 'blocked_by', key: blocker.key }],
    });
    const beforeAttach = board.snapshot();

    board.attachAgentChat(ticket.key, 'ses_linked');
    const attached = board.snapshot();
    assert.equal(attached.revision, beforeAttach.revision + 1);
    const card = attached.tickets[0];
    assert.equal(card.origin, 'manual');
    assert.equal(card.blocked_by, blocker.key);
    assert.equal(card.chat_availability, 'available');
    assert.equal(board.attachAgentChat(ticket.key, 'ses_linked').attached, false);
    assert.equal(board.snapshot().revision, attached.revision);

    board.commentAction(ticket.key, { action: 'post', body_md: 'Published text' });
    const posted = board.snapshot();
    assert.equal(posted.revision, attached.revision + 1);
    assert.equal(posted.tickets[0].comment_count, 1);
    board.draftComment(ticket.key, 'ses_author', { body_md: 'Private draft' });
    const pending = board.snapshot().tickets[0];
    assert.equal(pending.comment_count, 1);
    assert.equal(pending.approval_needed, true);
    assert.doesNotMatch(
        JSON.stringify(pending),
        /ses_linked|Published text|Private draft|pending_token/,
    );
});

test('a missing placement aborts the ticket, activity, and revision together', (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'task-board-'));
    const path = join(directory, 'board.sqlite');
    const board = openTaskBoard(path);
    const database = new DatabaseSync(path);
    t.after(() => {
        database.close();
        board.close();
        rmSync(directory, { recursive: true, force: true });
    });

    database.exec(`
        CREATE TRIGGER discard_placement AFTER INSERT ON ticket_events BEGIN
            DELETE FROM ticket_placements WHERE ticket_id = NEW.ticket_id;
        END;
    `);
    const empty = board.snapshot();
    const input = { title: 'Finish the handoff' };
    assert.throws(() => board.createTicket(input), /FOREIGN KEY constraint failed/);
    assert.deepEqual(board.snapshot(), empty);
    assert.equal(database.prepare('SELECT count(*) AS count FROM tickets').get()?.count, 0);
    assert.equal(database.prepare('SELECT count(*) AS count FROM ticket_events').get()?.count, 0);

    database.exec('DROP TRIGGER discard_placement');
    assert.equal(board.createTicket(input).key, 'CPK:1');
});

test('ticket edits reject stale writes and retain the same CPK across archive and restore', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key } = board.createTicket({ title: 'Queue a handoff' });
    const original = board.getTicket('CPK-1');
    assert.equal(original.key, key);

    const edited = board.updateTicket(key, {
        title: 'Finish the handoff',
        body_md: 'Review the checklist.',
        lane_id: 'review',
        archived: true,
        resolved: true,
        expected_row_version: original.row_version,
    });
    assert.equal(edited.lane_id, 'review');
    assert.equal(edited.body_md, 'Review the checklist.');
    assert.equal(edited.archived, true);
    assert.equal(edited.resolved, true);
    const archived = board.snapshot();
    assert.deepEqual(archived.tickets, []);
    assert.deepEqual(
        archived.archived.map((ticket) => ticket.key),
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
    assert.deepEqual(board.getTicket(key), edited);
    assert.deepEqual(board.snapshot(), archived);

    const restored = board.updateTicket(key, {
        archived: false,
        resolved: false,
        expected_row_version: edited.row_version,
    });
    assert.equal(restored.resolved, false);
    assert.equal(restored.archived, false);
    assert.equal(restored.key, key);
    assert.equal(board.snapshot().tickets[0].title, 'Finish the handoff');
    assert.deepEqual(
        restored.activity.map(({ kind }) => kind),
        ['edited', 'edited', 'created'],
    );
});

test('priority filters tickets without reordering the lane', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const first = board.createTicket({ title: 'First', priority_rank: 1 });
    const second = board.createTicket({ title: 'Second', priority_rank: 3 });
    assert.deepEqual(
        board.snapshot({ priority_rank: 3 }).tickets.map(({ key }) => key),
        [second.key],
    );
    const raised = board.updateTicket(first.key, {
        expected_row_version: first.row_version,
        priority_rank: 3,
    });
    assert.equal(raised.priority_rank, 3);
    assert.deepEqual(raised.activity[0].changed_fields, ['priority_rank']);
    assert.deepEqual(
        board.snapshot({ priority_rank: 3 }).tickets.map(({ key }) => key),
        [first.key, second.key],
    );
    const before = board.snapshot();
    assert.throws(
        () =>
            board.updateTicket(first.key, {
                expected_row_version: raised.row_version,
                priority_rank: '3',
            }),
        /priority/i,
    );
    assert.deepEqual(board.snapshot(), before);
    const cleared = board.updateTicket(first.key, {
        expected_row_version: raised.row_version,
        priority_rank: null,
    });
    assert.equal(cleared.priority_rank, null);
});

test('a version-one board upgrades and renaming a lane preserves its ticket placement and revisions', (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'task-board-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, 'board.sqlite');
    const original = new DatabaseSync(path);
    original.exec(readFileSync(new URL('../service/schema.sql', import.meta.url), 'utf8'));
    original.exec(`
        PRAGMA user_version = 1;
        BEGIN;
        INSERT INTO tickets (id, origin, creator, title) VALUES (1, 'manual', 'human', 'Existing ticket');
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank) VALUES (1, 'task', 'review', 1);
        COMMIT;
    `);
    original.close();

    const board = openTaskBoard(path);
    t.after(() => board.close());
    const before = board.snapshot();
    const detail = board.getTicket('CPK:1');
    assert.equal(detail.priority_rank, null);
    assert.throws(() => board.renameLane('review', '   '), /lane name/);
    assert.deepEqual(board.snapshot(), before);
    board.renameLane('review', 'Ready to review');

    const after = board.snapshot();
    assert.equal(after.revision, before.revision + 1);
    assert.deepEqual(
        after.lanes.find(({ id }) => id === 'review'),
        { id: 'review', name: 'Ready to review' },
    );
    assert.deepEqual(after.tickets, before.tickets);
    assert.deepEqual(board.getTicket('CPK:1'), detail);
});
