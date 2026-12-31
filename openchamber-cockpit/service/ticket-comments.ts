import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { TicketComment } from '../contracts.ts';
import { isSessionId, TaskBoardError } from './task-board-error.ts';

function commentBody(value: unknown): string {
    if (typeof value !== 'string' || !value.trim() || value.length > 8000 || value.includes('\0')) {
        throw new TaskBoardError('Enter a comment of 1 to 8,000 characters.');
    }
    return value;
}

function commentRow(row: Record<string, SQLOutputValue>): TicketComment {
    return {
        id: row.id as number,
        author: row.author as string,
        body_md: row.body_md as string,
        created_at: row.created_at as number,
        updated_at: row.updated_at as number,
    };
}

export function prepareTicketComments(database: DatabaseSync) {
    const all = database.prepare('SELECT * FROM ticket_comments WHERE ticket_id = ? ORDER BY id');
    const find = database.prepare('SELECT * FROM ticket_comments WHERE ticket_id = ? AND id = ?');
    const insert = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, body_md) VALUES (?, ?, ?) RETURNING id
    `);
    const edit = database.prepare('UPDATE ticket_comments SET body_md = ? WHERE id = ?');

    function requireComment(ticket: number, id: unknown) {
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
            throw new TaskBoardError('Choose a comment.');
        }
        const row = find.get(ticket, id);
        if (!row) throw new TaskBoardError('Comment not found.', 404);
        return commentRow(row);
    }

    return {
        forTicket: (ticket: number) => all.all(ticket).map(commentRow),
        postAgent(ticket: number, author: string, input: Record<string, unknown>) {
            if (!isSessionId(author)) {
                throw new TaskBoardError('A known agent chat is required.', 403);
            }
            const body = commentBody(input.body_md);
            const id = input.comment_id;
            if (id === undefined) {
                const inserted = insert.get(ticket, author, body)?.id as number | undefined;
                if (!inserted) throw new Error('SQLite did not return the comment.');
                return { changed: true, comment: requireComment(ticket, inserted) };
            }
            const previous = requireComment(ticket, id);
            if (previous.author !== author) {
                throw new TaskBoardError('Agents can only edit their own comments.', 403);
            }
            if (previous.body_md === body) {
                return { changed: false, comment: previous };
            }
            edit.run(body, previous.id);
            return { changed: true, comment: requireComment(ticket, previous.id) };
        },
        humanAction(ticket: number, input: Record<string, unknown>): boolean {
            if (input.action === 'post') {
                insert.get(ticket, 'human', commentBody(input.body_md));
                return true;
            }
            if (input.action !== 'edit') {
                throw new TaskBoardError('Choose a comment action.');
            }
            const comment = requireComment(ticket, input.comment_id);
            if (comment.author !== 'human') {
                throw new TaskBoardError('Only your own comments can be edited directly.', 403);
            }
            if (input.expected_body_md !== comment.body_md) {
                throw new TaskBoardError('This comment changed since it was opened.', 409);
            }
            const body = commentBody(input.body_md);
            if (body === comment.body_md) return false;
            edit.run(body, comment.id);
            return true;
        },
    };
}
