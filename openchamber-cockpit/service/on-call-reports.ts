import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type {
    OnCallCard,
    OnCallSnapshot,
    PriorityRank,
    ReportBucket,
    ReportObservation,
    ReportStatus,
} from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

export function reportBucket(value: unknown): ReportBucket {
    if (value === 'attention' || value === 'backlog') return value;
    throw new TaskBoardError('Choose an On-Call report bucket.');
}

export function reportStatus(value: unknown): ReportStatus {
    if (value === 'fyi' || value === 'action_required') return value;
    throw new TaskBoardError('Choose FYI or Action required.');
}

function optionalObservationRef(value: unknown) {
    if (value === undefined || value === null) return null;
    if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 200 ||
        [...value].some((character) => character.charCodeAt(0) < 32)
    ) {
        throw new TaskBoardError('Observation identifiers must be text of 1 to 200 characters.');
    }
    return value.trim();
}

export function parseReportObservation(input: unknown): ReportObservation | null {
    if (input === undefined) return null;
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new TaskBoardError('Enter an observation with its time.');
    }
    const { observed_at, trigger_id, finding_key } = input as Record<string, unknown>;
    if (
        typeof observed_at !== 'number' ||
        !Number.isSafeInteger(observed_at) ||
        observed_at < 0 ||
        !Number.isFinite(new Date(observed_at).getTime())
    ) {
        throw new TaskBoardError('Observation time must be UTC milliseconds.');
    }
    return {
        observed_at,
        trigger_id: optionalObservationRef(trigger_id),
        finding_key: optionalObservationRef(finding_key),
    };
}

export function reportCard(row: Record<string, SQLOutputValue>): OnCallCard {
    return {
        key: `CPK:${row.id}`,
        title: row.title as string,
        origin: row.origin as string,
        bucket: row.bucket as ReportBucket,
        report_status: row.report_status as ReportStatus,
        priority_rank: row.priority_rank as PriorityRank | null,
        resolved: row.resolved === 1,
        approval_needed: row.approval_needed === 1,
        activity_at: row.activity_at as number,
    };
}

function pageStart(cursor: unknown, revision: number, bucket: ReportBucket) {
    if (cursor === undefined) return { rank: 0, id: 0 };
    const match =
        typeof cursor === 'string' && /^(\d+):(attention|backlog):(\d+):(\d+)$/.exec(cursor);
    if (!match || Number(match[1]) !== revision || match[2] !== bucket) {
        throw new TaskBoardError('The On-Call list changed. Refresh before loading more.', 409);
    }
    const rank = Number(match[3]);
    const id = Number(match[4]);
    if (!Number.isSafeInteger(rank) || rank < 1 || !Number.isSafeInteger(id) || id < 1) {
        throw new TaskBoardError('The page cursor is invalid.');
    }
    return { rank, id };
}

export function prepareOnCallReports(database: DatabaseSync) {
    const revision = database.prepare('SELECT on_call_revision FROM app_state WHERE id = 1');
    const bump = database.prepare(
        'UPDATE app_state SET on_call_revision = on_call_revision + 1 WHERE id = 1',
    );
    const columns = `
        tickets.id, tickets.title, tickets.origin, place.on_call_bucket AS bucket, place.report_status, place.priority_rank,
        place.sort_rank, tickets.resolved_at IS NOT NULL AS resolved,
        coalesce(tickets.observed_at, tickets.created_at) AS activity_at,
        EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL) AS approval_needed
    `;
    const read = database.prepare(`
        SELECT ${columns}, tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.creator, tickets.created_at, tickets.observed_at, tickets.trigger_id, tickets.finding_key,
            place.archived_at IS NOT NULL AS archived
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.deleted_at IS NULL AND place.ticket_id = ?
    `);
    const page = database.prepare(`
        SELECT ${columns}
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.on_call_bucket = ? AND place.archived_at IS NULL AND place.deleted_at IS NULL
            AND (place.sort_rank, place.ticket_id) > (?, ?)
        ORDER BY place.sort_rank, place.ticket_id LIMIT ?
    `);
    const nextRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ?
    `);
    const count = database.prepare(`
        SELECT count(*) AS total FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ? AND archived_at IS NULL AND deleted_at IS NULL
    `);
    const insert = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, sort_rank, priority_rank, on_call_bucket, report_status)
        VALUES (?, 'on_call', ?, ?, 'backlog', ?)
    `);
    const update = database.prepare(`
        UPDATE ticket_placements
        SET on_call_bucket = ?, report_status = ?, sort_rank = ?, priority_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ? AND board = 'on_call'
    `);
    return {
        snapshot({
            bucket: value = 'backlog',
            cursor,
            limit = 25,
        }: Record<string, unknown>): OnCallSnapshot {
            const bucket = reportBucket(value);
            if (
                typeof limit !== 'number' ||
                !Number.isSafeInteger(limit) ||
                limit < 1 ||
                limit > 100
            ) {
                throw new TaskBoardError('Choose a page size from 1 to 100.');
            }
            const version = revision.get()?.on_call_revision as number;
            const start = pageStart(cursor, version, bucket);
            const rows = page.all(bucket, start.rank, start.id, limit + 1);
            const last = rows[limit - 1];
            return {
                revision: version,
                bucket,
                tickets: rows.slice(0, limit).map(reportCard),
                total: count.get(bucket)?.total as number,
                next_cursor:
                    rows.length > limit
                        ? `${version}:${bucket}:${last.sort_rank}:${last.id}`
                        : null,
            };
        },
        require(id: number) {
            const report = read.get(id);
            if (!report) throw new TaskBoardError('On-Call report not found.', 404);
            return report;
        },
        place(id: number, status: ReportStatus, priority: PriorityRank | null) {
            insert.run(id, nextRank.get('backlog')?.rank as number, priority, status);
        },
        updatePlacement(
            id: number,
            previous: Record<string, SQLOutputValue>,
            bucket: ReportBucket,
            status: ReportStatus,
            priority: PriorityRank | null,
            archived: boolean,
        ) {
            const rank =
                previous.bucket === bucket
                    ? previous.sort_rank
                    : (nextRank.get(bucket)?.rank as number);
            update.run(bucket, status, rank, priority, Number(archived), id);
        },
        bumpRevision: () => void bump.run(),
    };
}
