import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Tag } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

function tagInputs(input: unknown) {
    if (!Array.isArray(input) || input.length > 12) {
        throw new TaskBoardError('Use at most 12 tags per ticket.');
    }
    const names = new Map<string, string>();
    for (const value of input) {
        const label = typeof value === 'string' ? value.trim().normalize('NFC') : '';
        if (!label || label.length > 40 || label.includes('\0')) {
            throw new TaskBoardError('Use a tag name between 1 and 40 characters.');
        }
        const normalized = label.toLowerCase();
        if (!names.has(normalized)) names.set(normalized, label);
    }
    return names;
}

function tagRow(row: Record<string, SQLOutputValue>): Tag {
    return { id: row.id as number, name: row.name as string };
}

export function prepareTagStore(database: DatabaseSync) {
    const readTicketTags = database.prepare(`
        SELECT tags.id, tags.name, tags.normalized_name
        FROM ticket_tags AS link JOIN tags ON tags.id = link.tag_id
        WHERE link.ticket_id = ? ORDER BY tags.normalized_name
    `);
    const readBoardTags = database.prepare(`
        SELECT tags.id, tags.name, link.ticket_id
        FROM ticket_tags AS link
        JOIN tags ON tags.id = link.tag_id
        JOIN ticket_placements AS placement ON placement.ticket_id = link.ticket_id
        WHERE placement.board = 'task' AND placement.deleted_at IS NULL
        ORDER BY tags.normalized_name, tags.id
    `);
    const readLabel = database.prepare('SELECT id FROM tags WHERE normalized_name = ?');
    const insertLabel = database.prepare(
        'INSERT INTO tags(name, normalized_name) VALUES (?, ?) RETURNING id',
    );
    const attach = database.prepare('INSERT INTO ticket_tags(ticket_id, tag_id) VALUES (?, ?)');
    const detach = database.prepare('DELETE FROM ticket_tags WHERE ticket_id = ? AND tag_id = ?');

    return {
        forTicket: (id: number) => readTicketTags.all(id).map(tagRow),
        forTaskBoard() {
            const labels = new Map<number, Tag>();
            const byTicket = new Map<number, Tag[]>();
            for (const row of readBoardTags.all()) {
                const tag = tagRow(row);
                const id = row.ticket_id as number;
                labels.set(tag.id, tag);
                const attached = byTicket.get(id);
                if (attached) attached.push(tag);
                else byTicket.set(id, [tag]);
            }
            return { labels: [...labels.values()], byTicket };
        },
        replace(id: number, input: unknown): boolean {
            const next = tagInputs(input);
            const prior = readTicketTags.all(id);
            let changed = false;
            for (const row of prior) {
                if (!next.delete(row.normalized_name as string)) {
                    detach.run(id, row.id);
                    changed = true;
                }
            }
            for (const [normalized, label] of next) {
                const row = readLabel.get(normalized) ?? insertLabel.get(label, normalized);
                if (!row) throw new Error('The database did not return the tag.');
                attach.run(id, row.id);
                changed = true;
            }
            return changed;
        },
    };
}
