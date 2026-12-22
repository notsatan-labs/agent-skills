import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import type { CreatedTicket, TaskBoardSnapshot } from '../contracts.ts';

export class TaskBoardInputError extends Error {}

function transact<T>(
    database: DatabaseSync,
    begin: 'BEGIN' | 'BEGIN IMMEDIATE',
    operation: () => T,
): T {
    database.exec(begin);
    try {
        const result = operation();
        database.exec('COMMIT');
        return result;
    } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK');
        throw error;
    }
}

function requiredRow(row: Record<string, SQLOutputValue> | undefined) {
    if (!row) throw new Error('Cockpit SQLite query did not return the expected row.');
    return row;
}

export function openTaskBoard(path: string) {
    const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5000 });
    try {
        database.exec('PRAGMA journal_mode = WAL');
        transact(database, 'BEGIN IMMEDIATE', () => {
            const version = database.prepare('PRAGMA user_version').get()?.user_version;
            if (version === 0) {
                database.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
                database.exec('PRAGMA user_version = 1');
            } else if (version !== 1) {
                throw new Error('This Cockpit database requires a newer version of the extension.');
            }
        });
    } catch (error) {
        database.close();
        throw error;
    }

    const readRevision = database.prepare(
        'SELECT task_board_revision AS revision FROM app_state WHERE id = 1',
    );
    const readLanes = database.prepare('SELECT id, name FROM task_board_lanes ORDER BY position');
    const readTickets = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, placement.lane_id
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NULL
        ORDER BY placement.lane_id, placement.sort_rank, placement.ticket_id
    `);
    const findLane = database.prepare('SELECT id FROM task_board_lanes WHERE id = ?');
    const insertTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md)
        VALUES ('manual', 'human', ?, ?) RETURNING id, row_version
    `);
    const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank) VALUES (?, 'task', ?, ?)
    `);
    const insertCreatedEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, actor) VALUES (?, 'created', 'human')
    `);
    const bumpRevision = database.prepare(
        'UPDATE app_state SET task_board_revision = task_board_revision + 1 WHERE id = 1',
    );

    return {
        snapshot(): TaskBoardSnapshot {
            return transact(database, 'BEGIN', () => ({
                revision: requiredRow(readRevision.get()).revision as number,
                lanes: readLanes.all().map(({ id, name }) => ({
                    id: id as string,
                    name: name as string,
                })),
                tickets: readTickets.all().map(({ key, title, lane_id }) => ({
                    key: key as string,
                    title: title as string,
                    lane_id: lane_id as string,
                })),
            }));
        },
        createTicket({ title, body_md = '', lane_id }: Record<string, unknown>): CreatedTicket {
            if (typeof title !== 'string' || !title.trim() || title.trim().length > 200) {
                throw new TaskBoardInputError('Enter a title between 1 and 200 characters.');
            }
            if (typeof body_md !== 'string' || body_md.length > 8000) {
                throw new TaskBoardInputError('Notes must contain at most 8,000 characters.');
            }
            if (typeof lane_id !== 'string') {
                throw new TaskBoardInputError('Choose a Task board lane.');
            }

            return transact(database, 'BEGIN IMMEDIATE', () => {
                if (!findLane.get(lane_id)) {
                    throw new TaskBoardInputError('Choose a Task board lane.');
                }
                const row = requiredRow(insertTicket.get(title.trim(), body_md));
                const id = row.id as number;
                insertPlacement.run(id, lane_id, id);
                insertCreatedEvent.run(id);
                bumpRevision.run();
                return { key: `CPK:${id}`, row_version: row.row_version as number };
            });
        },
        close() {
            database.close();
        },
    };
}
