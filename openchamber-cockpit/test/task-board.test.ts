import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('a Task ticket and its creation event survive reopening the database', () => {
    const directory = mkdtempSync(join(tmpdir(), 'cockpit-'));
    const path = join(directory, 'cockpit.sqlite');
    try {
        const board = openTaskBoard(path);
        try {
            const empty = board.snapshot();
            assert.deepEqual(
                empty.lanes.map(({ name }) => name),
                ['Backlog', 'In progress', 'Waiting', 'Review'],
            );
            assert.deepEqual(empty.tickets, []);
            assert.deepEqual(board.createTicket({ title: 'Check handoff', lane_id: 'waiting' }), {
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
                    lane_id: 'waiting',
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

test('a missing placement aborts the ticket, activity, and revision together', (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'cockpit-'));
    const path = join(directory, 'cockpit.sqlite');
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
    const input = { title: 'Finish the handoff', lane_id: 'backlog' };
    assert.throws(() => board.createTicket(input), /FOREIGN KEY constraint failed/);
    assert.deepEqual(board.snapshot(), empty);
    assert.equal(database.prepare('SELECT count(*) AS count FROM tickets').get()?.count, 0);
    assert.equal(database.prepare('SELECT count(*) AS count FROM ticket_events').get()?.count, 0);

    database.exec('DROP TRIGGER discard_placement');
    assert.equal(board.createTicket(input).key, 'CPK:1');
});
