import type { DatabaseSync } from 'node:sqlite';
import type { TicketSession } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

function parseSessions(input: unknown) {
    if (!Array.isArray(input)) throw new TaskBoardError('Linked chats must be a list.');
    const sessions = new Map<string, TicketSession['availability']>();
    for (const value of input) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new TaskBoardError('Each linked chat needs a chat reference.');
        }
        const { session_ref: ref, availability } = value as Record<string, unknown>;
        if (typeof ref !== 'string' || !/^ses_[a-z0-9_-]{1,120}$/i.test(ref)) {
            throw new TaskBoardError('Invalid chat reference.');
        }
        if (
            availability !== 'available' &&
            availability !== 'unavailable' &&
            availability !== 'deleted'
        ) {
            throw new TaskBoardError('Invalid chat availability.');
        }
        sessions.set(ref, availability);
    }
    return sessions;
}

export function prepareTicketSessions(database: DatabaseSync) {
    const read = database.prepare(`
        SELECT session_ref, availability FROM ticket_sessions
        WHERE ticket_id = ? ORDER BY created_at, session_ref
    `);
    const remove = database.prepare(
        'DELETE FROM ticket_sessions WHERE ticket_id = ? AND session_ref = ?',
    );
    const save = database.prepare(`
        INSERT INTO ticket_sessions (ticket_id, session_ref, availability) VALUES (?, ?, ?)
        ON CONFLICT (ticket_id, session_ref) DO UPDATE SET availability = excluded.availability
        WHERE availability <> excluded.availability
    `);
    return {
        forTicket: (id: number): TicketSession[] =>
            read.all(id).map(({ session_ref, availability }) => ({
                session_ref: session_ref as string,
                availability: availability as TicketSession['availability'],
            })),
        replace(id: number, input: unknown): boolean {
            const sessions = parseSessions(input);
            let changed = false;
            for (const { session_ref } of read.all(id)) {
                if (!sessions.has(session_ref as string)) {
                    remove.run(id, session_ref);
                    changed = true;
                }
            }
            for (const [ref, availability] of sessions) {
                if (save.run(id, ref, availability).changes > 0) changed = true;
            }
            return changed;
        },
    };
}
