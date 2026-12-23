import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { TicketComment } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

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
        body_md: row.body_md as string | null,
        pending_body_md: row.pending_body_md as string | null,
        pending_token: row.pending_token as string | null,
        approved_by: row.approved_by as string | null,
        created_at: row.created_at as number,
        updated_at: row.updated_at as number | null,
    };
}

function changedDraft(row: Record<string, SQLOutputValue> | undefined) {
    if (!row) throw new Error('SQLite did not return the comment draft.');
    return { changed: true, comment: commentRow(row) };
}

export function publishedComments(comments: TicketComment[]) {
    return comments
        .filter(({ body_md }) => body_md !== null)
        .map(({ pending_body_md: _draft, pending_token: _token, ...comment }) => comment);
}

export function prepareTicketComments(database: DatabaseSync) {
    const all = database.prepare('SELECT * FROM ticket_comments WHERE ticket_id = ? ORDER BY id');
    const find = database.prepare('SELECT * FROM ticket_comments WHERE ticket_id = ? AND id = ?');
    const post = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, body_md) VALUES (?, 'human', ?)
    `);
    const edit = database.prepare('UPDATE ticket_comments SET body_md = ? WHERE id = ?');
    const insertDraft = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, pending_body_md, pending_token)
        VALUES (?, ?, ?, ?) RETURNING *
    `);
    const replaceDraft = database.prepare(`
        UPDATE ticket_comments SET pending_body_md = ?, pending_token = ? WHERE id = ? RETURNING *
    `);
    const approve = database.prepare(`
        UPDATE ticket_comments
        SET body_md = pending_body_md, pending_body_md = NULL, pending_token = NULL, approved_by = 'human'
        WHERE id = ?
    `);
    const discard = database.prepare(`
        UPDATE ticket_comments SET pending_body_md = NULL, pending_token = NULL WHERE id = ?
    `);
    const remove = database.prepare('DELETE FROM ticket_comments WHERE id = ?');

    function requireComment(ticket: number, id: unknown) {
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
            throw new TaskBoardError('Choose a comment.');
        }
        const row = find.get(ticket, id);
        if (!row) throw new TaskBoardError('Comment not found.', 404);
        return commentRow(row);
    }

    function dismissPending(comment: TicketComment) {
        if (comment.body_md === null) remove.run(comment.id);
        else discard.run(comment.id);
    }

    return {
        forTicket: (ticket: number) => all.all(ticket).map(commentRow),
        draft(ticket: number, author: string, input: Record<string, unknown>) {
            if (!/^ses_[a-z0-9_-]{1,120}$/i.test(author)) {
                throw new TaskBoardError('A known agent chat is required.', 403);
            }
            const body = commentBody(input.body_md);
            const id = input.comment_id;
            if (id === undefined) {
                return changedDraft(insertDraft.get(ticket, author, body, randomUUID()));
            }
            const previous = requireComment(ticket, id);
            if (previous.author !== author) {
                throw new TaskBoardError(
                    'Agents can only draft changes to their own comments.',
                    403,
                );
            }
            if (
                previous.pending_body_md === body ||
                (previous.pending_body_md === null && previous.body_md === body)
            ) {
                return { changed: false, comment: previous };
            }
            return changedDraft(replaceDraft.get(body, randomUUID(), previous.id));
        },
        humanAction(ticket: number, input: Record<string, unknown>): boolean {
            if (input.action === 'post') {
                post.run(ticket, commentBody(input.body_md));
                return true;
            }
            const comment = requireComment(ticket, input.comment_id);
            if (input.action === 'edit') {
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
            }
            if (
                input.action !== 'approve' &&
                input.action !== 'decline' &&
                input.action !== 'rewrite'
            ) {
                throw new TaskBoardError('Choose a comment action.');
            }
            if (!comment.pending_token || input.pending_token !== comment.pending_token) {
                throw new TaskBoardError(
                    'The pending draft has changed. Load the current draft.',
                    409,
                );
            }
            if (input.action === 'approve') approve.run(comment.id);
            else if (input.action === 'decline') dismissPending(comment);
            else {
                post.run(ticket, commentBody(input.body_md));
                dismissPending(comment);
            }
            return true;
        },
    };
}
