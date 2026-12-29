import type { DatabaseSync } from 'node:sqlite';
import { MAX_TICKET_LINKS, RELATION_LABELS, type TicketLink } from '../contracts.ts';
import { parseTicketId } from '../ticket-key.ts';
import { TaskBoardError } from './task-board-error.ts';

const storedKinds = {
    related: 'related',
    blocks: 'blocks',
    blocked_by: 'blocks',
    parent: 'parent',
    subtask: 'parent',
} as const;

type StoredKind = (typeof storedKinds)[keyof typeof storedKinds];
type LinkRow = { from_ticket: number; to_ticket: number; kind: StoredKind };

function otherEnd(link: LinkRow, id: number) {
    return link.from_ticket === id ? link.to_ticket : link.from_ticket;
}

function identity({ from_ticket, to_ticket, kind }: LinkRow) {
    return `${from_ticket}:${to_ticket}:${kind}`;
}

export function prepareTicketLinks(database: DatabaseSync) {
    const read = database.prepare(`
        SELECT link.from_ticket, link.to_ticket, link.kind, peer.title
        FROM ticket_links AS link
        JOIN tickets AS peer ON peer.id = CASE
            WHEN link.from_ticket = ? THEN link.to_ticket ELSE link.from_ticket END
        JOIN ticket_placements AS peer_place ON peer_place.ticket_id = peer.id
        WHERE (link.from_ticket = ? OR link.to_ticket = ?) AND peer_place.deleted_at IS NULL
        ORDER BY peer.id, link.kind, link.from_ticket
    `);
    const findTicket = database.prepare(`
        SELECT ticket_id AS id FROM ticket_placements WHERE ticket_id = ? AND deleted_at IS NULL
    `);
    const countLinks = database.prepare(`
        SELECT count(*) AS total FROM ticket_links AS link
        JOIN ticket_placements AS peer ON peer.ticket_id = CASE
            WHEN link.from_ticket = ? THEN link.to_ticket ELSE link.from_ticket END
        WHERE (link.from_ticket = ? OR link.to_ticket = ?) AND peer.deleted_at IS NULL
    `);
    const insert = database.prepare(`
        INSERT INTO ticket_links(from_ticket, to_ticket, kind) VALUES (?, ?, ?)
    `);
    const remove = database.prepare(`
        DELETE FROM ticket_links WHERE from_ticket = ? AND to_ticket = ? AND kind = ?
    `);

    function parseLinks(id: number, input: unknown) {
        if (!Array.isArray(input) || input.length > MAX_TICKET_LINKS) {
            throw new TaskBoardError(`Use at most ${MAX_TICKET_LINKS} relationships per ticket.`);
        }
        const links = new Map<string, LinkRow>();
        for (const value of input) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) {
                throw new TaskBoardError('Each relationship needs a ticket key and type.');
            }
            const { key, kind } = value as Record<string, unknown>;
            if (typeof kind !== 'string' || !Object.hasOwn(RELATION_LABELS, kind)) {
                throw new TaskBoardError('Choose a relationship type.');
            }
            const other = parseTicketId(key);
            if (other === null) throw new TaskBoardError('Enter a ticket key such as CPK:42.');
            if (other === id) throw new TaskBoardError('A ticket cannot be linked to itself.');
            if (!findTicket.get(other)) throw new TaskBoardError('Linked ticket not found.', 404);
            const forward =
                kind === 'related' ? id < other : kind === 'blocks' || kind === 'subtask';
            const link = {
                from_ticket: forward ? id : other,
                to_ticket: forward ? other : id,
                kind: storedKinds[kind as TicketLink['kind']],
            };
            links.set(identity(link), link);
        }
        return links;
    }

    function all(id: number) {
        return read.all(id, id, id).map((row) => ({
            from_ticket: row.from_ticket as number,
            to_ticket: row.to_ticket as number,
            kind: row.kind as StoredKind,
            title: row.title as string,
        }));
    }

    return {
        forTicket(id: number): TicketLink[] {
            return all(id).map((link) => {
                const forward = link.from_ticket === id;
                let kind: TicketLink['kind'] = 'related';
                if (link.kind === 'blocks') kind = forward ? 'blocks' : 'blocked_by';
                if (link.kind === 'parent') kind = forward ? 'subtask' : 'parent';
                return { kind, key: `CPK:${otherEnd(link, id)}`, title: link.title };
            });
        },
        replace(id: number, input: unknown): Set<number> {
            const next = parseLinks(id, input);
            const affected = new Set<number>();
            for (const link of all(id)) {
                if (!next.delete(identity(link))) {
                    remove.run(link.from_ticket, link.to_ticket, link.kind);
                    affected.add(otherEnd(link, id));
                }
            }
            for (const link of next.values()) {
                insert.run(link.from_ticket, link.to_ticket, link.kind);
                const other = otherEnd(link, id);
                if ((countLinks.get(other, other, other)?.total as number) > MAX_TICKET_LINKS) {
                    throw new TaskBoardError(
                        `CPK:${other} already has ${MAX_TICKET_LINKS} relationships.`,
                    );
                }
                affected.add(other);
            }
            return affected;
        },
    };
}
