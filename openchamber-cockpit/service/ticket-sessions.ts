import type { DatabaseSync } from 'node:sqlite';
import type { TicketSession } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

export function prepareTicketSessions(database: DatabaseSync) {
    const read = database.prepare(`
        SELECT session_ref, availability, created_at FROM ticket_sessions
        WHERE ticket_id = ? ORDER BY created_at, session_ref
    `);
    const attach = database.prepare(`
        INSERT INTO ticket_sessions (ticket_id, session_ref, availability) VALUES (?, ?, 'available')
        ON CONFLICT (ticket_id, session_ref) DO UPDATE SET availability = 'available'
        WHERE availability <> 'available'
    `);
    return {
        forTicket: (id: number): TicketSession[] =>
            read.all(id).map(({ session_ref, availability, created_at }) => ({
                session_ref: session_ref as string,
                availability: availability as TicketSession['availability'],
                linked_at: created_at as number,
            })),
        attach(id: number, ref: unknown): boolean {
            if (typeof ref !== 'string' || !/^ses_[a-z0-9_-]{1,120}$/i.test(ref)) {
                throw new TaskBoardError('Invalid chat reference.');
            }
            return attach.run(id, ref).changes > 0;
        },
    };
}
