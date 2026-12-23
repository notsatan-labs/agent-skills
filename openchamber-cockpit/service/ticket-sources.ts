import type { DatabaseSync } from 'node:sqlite';
import { MAX_TICKET_SOURCES, SOURCE_LABELS, type TicketSource } from '../contracts.ts';
import { normalizeSourceUrl } from '../source-url.ts';
import { TaskBoardError } from './task-board-error.ts';

function optionalText(value: unknown, limit: number, field: string): string | null {
    if (value == null) return null;
    if (typeof value !== 'string' || value.trim().length > limit || value.includes('\0')) {
        throw new TaskBoardError(`Use at most ${limit} characters for a link's ${field}.`);
    }
    return value.trim() || null;
}

function parseSources(input: unknown) {
    if (!Array.isArray(input) || input.length > MAX_TICKET_SOURCES) {
        throw new TaskBoardError(`Use at most ${MAX_TICKET_SOURCES} linked work items per ticket.`);
    }
    const sources = new Map<string, TicketSource>();
    for (const value of input) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new TaskBoardError('Each linked work item must be a link.');
        }
        const { kind, url, title, context } = value as Record<string, unknown>;
        if (typeof kind !== 'string' || !Object.hasOwn(SOURCE_LABELS, kind)) {
            throw new TaskBoardError('Choose Jira, Pull request, or Confluence for each link.');
        }
        const sourceKind = kind as TicketSource['kind'];
        const normalized = normalizeSourceUrl(url, sourceKind);
        if (!normalized) {
            throw new TaskBoardError(
                'Enter an HTTP or HTTPS URL without credentials (at most 2,048 characters).',
            );
        }
        sources.set(normalized, {
            kind: sourceKind,
            url: normalized,
            title: optionalText(title, 200, 'title'),
            context: optionalText(context, 160, 'context'),
        });
    }
    return sources;
}

export function prepareTicketSources(database: DatabaseSync) {
    const read = database.prepare(`
        SELECT kind, url, title, context FROM ticket_sources WHERE ticket_id = ? ORDER BY id
    `);
    const remove = database.prepare('DELETE FROM ticket_sources WHERE ticket_id = ? AND url = ?');
    const save = database.prepare(`
        INSERT INTO ticket_sources(ticket_id, kind, url, title, context) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(ticket_id, url) DO UPDATE
        SET kind = excluded.kind, title = excluded.title, context = excluded.context
        WHERE kind IS NOT excluded.kind OR title IS NOT excluded.title OR context IS NOT excluded.context
    `);

    return {
        forTicket: (ticketId: number): TicketSource[] =>
            read.all(ticketId).map(({ kind, url, title, context }) => ({
                kind: kind as TicketSource['kind'],
                url: url as string,
                title: title as string | null,
                context: context as string | null,
            })),
        replace(ticketId: number, input: unknown): boolean {
            const sources = parseSources(input);
            let changed = false;
            for (const { url } of read.all(ticketId)) {
                if (!sources.has(url as string)) {
                    remove.run(ticketId, url);
                    changed = true;
                }
            }
            for (const { kind, url, title, context } of sources.values()) {
                if (save.run(ticketId, kind, url, title, context).changes > 0) changed = true;
            }
            return changed;
        },
    };
}
