import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import type {
    BoardCard,
    CreatedTicket,
    OnCallReport,
    PriorityRank,
    Tag,
    TaskBoardSnapshot,
    TaskCard,
    TaskTicket,
    TicketActivity,
    TicketComments,
    TicketSession,
} from '../contracts.ts';
import { parseTicketId } from '../ticket-key.ts';
import { prepareCoverageFleet } from './coverage-fleet-store.ts';
import { prepareCoverageStore } from './coverage-store.ts';
import {
    parseReportObservation,
    prepareOnCallReports,
    reportBucket,
    reportCard,
    reportStatus,
} from './on-call-reports.ts';
import { activeSprints, prepareSprintStore } from './sprint-store.ts';
import { prepareTagStore } from './tag-store.ts';
import { isSessionId, TaskBoardError } from './task-board-error.ts';
import { prepareTicketComments } from './ticket-comments.ts';
import { prepareTicketLinks } from './ticket-links.ts';
import { prepareTicketSources } from './ticket-sources.ts';

type CommentBoard = 'task' | 'on_call';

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

function ticketId(key: unknown): number {
    const id = parseTicketId(key);
    if (id === null) throw new TaskBoardError('Enter a ticket key such as CPK:42.');
    return id;
}

function requiredText(value: unknown, max: number, message: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed || trimmed.length > max || (typeof value === 'string' && value.includes('\0'))) {
        throw new TaskBoardError(message);
    }
    return trimmed;
}

function ticketTitle(value: unknown): string {
    return requiredText(value, 200, 'Enter a title between 1 and 200 characters.');
}

function ticketNotes(value: unknown): string {
    if (typeof value !== 'string' || value.length > 8000) {
        throw new TaskBoardError('Notes must be text of at most 8,000 characters.');
    }
    return value;
}

function priorityRank(value: unknown): PriorityRank | null {
    if (value === null || value === 1 || value === 2 || value === 3) return value;
    throw new TaskBoardError('Choose Low, Medium, High, or no priority.');
}

function taskCard(
    {
        key,
        title,
        lane_id,
        resolved,
        priority_rank,
        approval_needed,
    }: Record<string, SQLOutputValue>,
    tags: Tag[],
): TaskCard {
    return {
        key: key as string,
        title: title as string,
        lane_id: lane_id as string,
        resolved: resolved === 1,
        tags,
        priority_rank: priority_rank as PriorityRank | null,
        approval_needed: approval_needed === 1,
    };
}

function changedFieldNames(
    prior: Record<string, SQLOutputValue>,
    values: Record<string, SQLOutputValue>,
) {
    return Object.entries(values)
        .filter(([name, value]) => prior[name] !== value)
        .map(([name]) => name);
}

function requiredRow(row: Record<string, SQLOutputValue> | undefined) {
    if (!row) throw new Error('SQLite query did not return the expected row.');
    return row;
}

export function openTaskBoard(path: string, { now = () => new Date() }: { now?: () => Date } = {}) {
    const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5000 });
    const read = <T>(operation: () => T) => transact(database, 'BEGIN', operation);
    const write = <T>(operation: () => T) => transact(database, 'BEGIN IMMEDIATE', operation);
    try {
        database.exec('PRAGMA journal_mode = WAL');
        write(() => {
            const initialized = database
                .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'app_state'")
                .get();
            if (!initialized)
                database.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
        });
    } catch (error) {
        database.close();
        throw error;
    }

    const sprints = prepareSprintStore(database);
    const tags = prepareTagStore(database);
    const sources = prepareTicketSources(database);
    const links = prepareTicketLinks(database);
    const comments = prepareTicketComments(database);
    const reports = prepareOnCallReports(database);
    const nowMilliseconds = () => now().getTime();
    const coverage = prepareCoverageStore(database, write, nowMilliseconds);
    const coverageFleet = prepareCoverageFleet(database, write, nowMilliseconds);
    const awaitingApproval = `EXISTS (
        SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL
    ) AS approval_needed`;
    const publishedComments = `(
        SELECT count(*) FROM ticket_comments WHERE ticket_id = tickets.id AND body_md IS NOT NULL
    ) AS comment_count`;
    const cardColumns = `
        tickets.id, 'CPK:' || tickets.id AS key, tickets.title, tickets.origin, placement.lane_id,
        placement.priority_rank, tickets.resolved_at IS NOT NULL AS resolved,
        ${awaitingApproval}, ${publishedComments},
        CASE WHEN EXISTS (SELECT 1 FROM ticket_sessions WHERE ticket_id = tickets.id)
            THEN 'available' END AS chat_availability,
        (
            SELECT 'CPK:' || link.from_ticket FROM ticket_links AS link
            JOIN ticket_placements AS blocker ON blocker.ticket_id = link.from_ticket
            WHERE link.to_ticket = tickets.id AND link.kind = 'blocks' AND blocker.deleted_at IS NULL
            ORDER BY link.from_ticket LIMIT 1
        ) AS blocked_by
    `;
    const readRevision = database.prepare(
        'SELECT task_board_revision AS revision FROM app_state WHERE id = 1',
    );
    const readLanes = database.prepare('SELECT id, name FROM task_board_lanes ORDER BY position');
    const readTickets = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NULL AND placement.deleted_at IS NULL
        ORDER BY placement.lane_id, placement.sort_rank, placement.ticket_id
    `);
    const readArchived = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NOT NULL AND placement.deleted_at IS NULL
        ORDER BY placement.archived_at DESC, placement.ticket_id DESC
    `);
    const readTicket = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, tickets.origin, placement.lane_id, placement.sort_rank, placement.priority_rank,
            tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.resolved_at IS NOT NULL AS resolved,
            placement.archived_at IS NOT NULL AS archived, ${awaitingApproval}, ${publishedComments}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.deleted_at IS NULL AND placement.ticket_id = ?
    `);
    const readActivity = database.prepare(`
        SELECT id, kind, created_at, changed_fields FROM ticket_events
        WHERE ticket_id = ? ORDER BY id DESC LIMIT 50
    `);
    const readSessions = database.prepare(`
        SELECT session_ref, created_at FROM ticket_sessions
        WHERE ticket_id = ? ORDER BY created_at, session_ref
    `);
    const attachSession = database.prepare(`
        INSERT INTO ticket_sessions (ticket_id, session_ref) VALUES (?, ?)
        ON CONFLICT (ticket_id, session_ref) DO NOTHING
    `);
    const findLane = database.prepare('SELECT id FROM task_board_lanes WHERE id = ?');
    const nextLaneRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'task' AND lane_id = ?
    `);
    const insertTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md)
        VALUES (?, ?, ?, ?) RETURNING id, row_version
    `);
    const insertReportTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md, observed_at, trigger_id, finding_key)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id
    `);
    const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank, priority_rank)
        VALUES (?, 'task', ?, ?, ?)
    `);
    const softDeletePlacement = database.prepare(`
        UPDATE ticket_placements
        SET deleted_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
        WHERE ticket_id = ? AND board = 'task' AND deleted_at IS NULL
    `);
    const bumpLinkedPeers = database.prepare(`
        UPDATE tickets
        SET row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id IN (
            SELECT CASE WHEN from_ticket = ? THEN to_ticket ELSE from_ticket END
            FROM ticket_links WHERE from_ticket = ? OR to_ticket = ?
        )
    `);
    const writeEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, changed_fields) VALUES (?, ?, ?)
    `);
    const bumpRevision = database.prepare(
        'UPDATE app_state SET task_board_revision = task_board_revision + 1 WHERE id = 1',
    );
    const updateContent = database.prepare(`
        UPDATE tickets
        SET title = ?, body_md = ?,
            resolved_at = CASE WHEN ? THEN coalesce(resolved_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END,
            row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id = ?
    `);
    const updatePlacement = database.prepare(`
        UPDATE ticket_placements
        SET lane_id = ?, sort_rank = ?, priority_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ?
    `);
    const updateLane = database.prepare(
        'UPDATE task_board_lanes SET name = ? WHERE id = ? AND name <> ?',
    );
    const bumpLinkedTicket = database.prepare(`
        UPDATE tickets SET row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id = ?
    `);
    const bumpDetail = database.prepare(
        'UPDATE tickets SET detail_revision = detail_revision + 1 WHERE id = ?',
    );

    function insertEvent(id: number, kind: TicketActivity['kind'], fields: string[]) {
        writeEvent.run(id, kind, JSON.stringify(fields));
    }

    function replaceLinks(id: number, requested: unknown) {
        const affected = links.replace(id, requested);
        for (const other of affected) {
            bumpLinkedTicket.run(other);
            insertEvent(other, 'edited', ['links']);
        }
        return affected.size > 0;
    }

    function requireTask(id: number) {
        const ticket = readTicket.get(id);
        if (!ticket) throw new TaskBoardError('Task ticket not found.', 404);
        return ticket;
    }

    function commentSnapshot(id: number, ticket: Record<string, SQLOutputValue>): TicketComments {
        return {
            detail_revision: ticket.detail_revision as number,
            comments: comments.forTicket(id),
        };
    }

    function commentTicket(id: number, board: CommentBoard) {
        return board === 'task' ? requireTask(id) : reports.require(id);
    }

    function noteCommentChange(
        id: number,
        prior: Record<string, SQLOutputValue>,
        board: CommentBoard,
    ) {
        bumpDetail.run(id);
        const current = commentTicket(id, board);
        const approvalChanged = current.approval_needed !== prior.approval_needed;
        if (board === 'task' && (approvalChanged || current.comment_count !== prior.comment_count))
            bumpRevision.run();
        if (board === 'on_call' && approvalChanged) reports.bumpRevision();
        return current;
    }

    function sessionsForTicket(id: number): TicketSession[] {
        return readSessions.all(id).map(({ session_ref, created_at }) => ({
            session_ref: session_ref as string,
            availability: 'available',
            linked_at: created_at as number,
        }));
    }

    function activity(id: number): TicketActivity[] {
        return readActivity.all(id).map((event) => ({
            id: event.id as number,
            kind: event.kind as TicketActivity['kind'],
            created_at: event.created_at as number,
            changed_fields: JSON.parse(event.changed_fields as string) as string[],
        }));
    }

    function sharedDetail(id: number, row: Record<string, SQLOutputValue>) {
        return {
            body_md: row.body_md as string,
            row_version: row.row_version as number,
            archived: row.archived === 1,
            sources: sources.forTicket(id),
            links: links.forTicket(id),
            sessions: sessionsForTicket(id),
            ...commentSnapshot(id, row),
            activity: activity(id),
        };
    }

    function reportDetail(id: number, report = reports.require(id)): OnCallReport {
        return {
            ...reportCard(report),
            ...sharedDetail(id, report),
            creator: report.creator as string,
            created_at: report.created_at as number,
            observation:
                report.observed_at === null
                    ? null
                    : {
                          observed_at: report.observed_at as number,
                          trigger_id: report.trigger_id as string | null,
                          finding_key: report.finding_key as string | null,
                      },
        };
    }

    function detail(id: number, ticket = requireTask(id)): TaskTicket {
        return {
            ...taskCard(ticket, tags.forTicket(id)),
            ...sharedDetail(id, ticket),
            origin: ticket.origin as string,
            sprints: sprints.forTicket(id),
        };
    }

    function lane(value: unknown): string {
        if (typeof value !== 'string' || !findLane.get(value)) {
            throw new TaskBoardError('Choose a Task board lane.');
        }
        return value;
    }

    return {
        ...coverage,
        ...coverageFleet,
        fleetSnapshot: () => read(coverageFleet.fleetSnapshot),
        coverageDisplay: () => read(coverage.coverageDisplay),
        coverageSetup: () => read(coverage.coverageSetup),
        onCallSnapshot: (input: Record<string, unknown> = {}) =>
            read(() => reports.snapshot(input)),
        createReport(input: Record<string, unknown>, actor = 'human'): OnCallReport {
            const title = ticketTitle(input.title);
            const notes = ticketNotes(input.body_md === undefined ? '' : input.body_md);
            const status = reportStatus(input.report_status);
            const priority = priorityRank(
                input.priority_rank === undefined ? null : input.priority_rank,
            );
            const observation = parseReportObservation(input.observation);
            return write(() => {
                if (actor !== 'human' && coverage.isCallerWindDownCompleted(actor)) {
                    throw new TaskBoardError(
                        'SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.',
                        409,
                    );
                }
                const { id } = requiredRow(
                    insertReportTicket.get(
                        actor === 'human' ? 'manual' : 'on_call',
                        actor,
                        title,
                        notes,
                        observation?.observed_at ?? null,
                        observation?.trigger_id ?? null,
                        observation?.finding_key ?? null,
                    ),
                ) as { id: number };
                reports.place(id, status, priority);
                if (input.sources !== undefined) sources.replace(id, input.sources);
                insertEvent(id, 'created', []);
                reports.bumpRevision();
                return reportDetail(id);
            });
        },
        getReport(key: string): OnCallReport {
            const id = ticketId(key);
            return read(() => reportDetail(id));
        },
        updateReport(key: string, changes: Record<string, unknown>, actor = 'human'): OnCallReport {
            const id = ticketId(key);
            return write(() => {
                if (actor !== 'human' && coverage.isCallerWindDownCompleted(actor)) {
                    throw new TaskBoardError(
                        'SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.',
                        409,
                    );
                }
                const prior = reports.require(id);
                if (!Number.isSafeInteger(changes.expected_detail_revision)) {
                    throw new TaskBoardError('A report revision is required.');
                }
                if (changes.expected_detail_revision !== prior.detail_revision) {
                    throw new TaskBoardError(
                        'This report changed since it was opened. Check the latest version.',
                        409,
                    );
                }
                const title =
                    changes.title === undefined
                        ? (prior.title as string)
                        : ticketTitle(changes.title);
                const notes =
                    changes.body_md === undefined
                        ? (prior.body_md as string)
                        : ticketNotes(changes.body_md);
                const bucket = reportBucket(
                    changes.bucket === undefined ? prior.bucket : changes.bucket,
                );
                const status = reportStatus(
                    changes.report_status === undefined
                        ? prior.report_status
                        : changes.report_status,
                );
                const priority = priorityRank(
                    changes.priority_rank === undefined
                        ? prior.priority_rank
                        : changes.priority_rank,
                );
                const resolved =
                    changes.resolved === undefined ? prior.resolved === 1 : changes.resolved;
                const archived =
                    changes.archived === undefined ? prior.archived === 1 : changes.archived;
                if (typeof resolved !== 'boolean' || typeof archived !== 'boolean') {
                    throw new TaskBoardError('Report status and archive flags must be boolean.');
                }
                const fields = changedFieldNames(prior, {
                    title,
                    body_md: notes,
                    bucket,
                    report_status: status,
                    priority_rank: priority,
                    resolved: Number(resolved),
                    archived: Number(archived),
                });
                if (changes.sources !== undefined && sources.replace(id, changes.sources))
                    fields.push('sources');
                if (fields.length === 0) return reportDetail(id, prior);
                updateContent.run(title, notes, Number(resolved), id);
                if (
                    fields.some((name) =>
                        ['bucket', 'report_status', 'priority_rank', 'archived'].includes(name),
                    )
                ) {
                    reports.updatePlacement(id, prior, bucket, status, priority, archived);
                }
                insertEvent(id, 'edited', fields);
                reports.bumpRevision();
                return reportDetail(id);
            });
        },
        snapshot({
            sprint_id,
            tag_id,
            priority_rank = null,
        }: {
            sprint_id?: number;
            tag_id?: number;
            priority_rank?: number | null;
        } = {}): TaskBoardSnapshot {
            return read(() => {
                const selectedPriority = priorityRank(priority_rank);
                const allSprints = sprints.all();
                const active = activeSprints(allSprints, now());
                // Keep the earlier sprint as the default during overlapping timezone windows.
                const defaultSprint = active.at(-1)?.id ?? null;
                const selected = sprint_id === undefined ? null : sprints.require(sprint_id).id;
                if (tag_id !== undefined && (!Number.isSafeInteger(tag_id) || tag_id < 1)) {
                    throw new TaskBoardError('Choose a tag from the board.');
                }
                const boardTags = tags.forTaskBoard();
                const selectedTag = boardTags.labels.find(({ id }) => id === tag_id)?.id ?? null;
                const memberships = sprints.membershipIds();
                const boardCard = (row: Record<string, SQLOutputValue>): BoardCard => ({
                    ...taskCard(row, boardTags.byTicket.get(row.id as number) ?? []),
                    sprint_ids: memberships.get(row.id as number) ?? [],
                    origin: row.origin as string,
                    comment_count: row.comment_count as number,
                    chat_availability: row.chat_availability as BoardCard['chat_availability'],
                    blocked_by: row.blocked_by as string | null,
                });
                const matchesFilters = (card: TaskCard) =>
                    (selectedTag === null || card.tags.some(({ id }) => id === selectedTag)) &&
                    (selectedPriority === null || card.priority_rank === selectedPriority);
                const cards = readTickets.all().map(boardCard).filter(matchesFilters);
                const visible = (card: { sprint_ids: number[] }) =>
                    selected === null || card.sprint_ids.includes(selected);
                const summarySprint = selected ?? defaultSprint;
                const open = cards.filter((card) => !card.resolved);
                const inSprint =
                    summarySprint === null
                        ? 0
                        : open.filter((card) => card.sprint_ids.includes(summarySprint)).length;
                return {
                    revision: requiredRow(readRevision.get()).revision as number,
                    lanes: readLanes
                        .all()
                        .map(({ id, name }) => ({ id: id as string, name: name as string })),
                    tickets: cards.filter(visible),
                    archived: readArchived
                        .all()
                        .map(boardCard)
                        .filter(matchesFilters)
                        .filter(visible),
                    tags: boardTags.labels,
                    selected_tag_id: selectedTag,
                    selected_priority_rank: selectedPriority,
                    sprints: allSprints,
                    active_sprint_id: defaultSprint,
                    active_sprints: active,
                    selected_sprint_id: selected,
                    open_in_sprint: inSprint,
                    open_outside_sprint: open.length - inSprint,
                };
            });
        },
        createAgentTicket(
            input: Record<string, unknown>,
            caller: string,
        ): TaskTicket | OnCallReport {
            const origin = input.origin;
            if (origin !== 'agent' && origin !== 'on_call') {
                throw new TaskBoardError('Specify ticket origin as "agent" or "on_call".');
            }
            if (origin === 'agent' && coverage.isKnownOnCallSession(caller)) {
                throw new TaskBoardError(
                    'On-Call sessions cannot create regular Task Board tickets. Use origin "on_call".',
                    403,
                );
            }
            if (origin === 'on_call') return this.createReport(input, caller);
            const { title, body_md = '', priority_rank = null } = input;
            const name = ticketTitle(title);
            const notes = ticketNotes(body_md);
            const priority = priorityRank(priority_rank);
            return write(() => {
                const laneId = 'backlog';
                const rank = requiredRow(nextLaneRank.get(laneId)).rank as number;
                const row = requiredRow(insertTicket.get('agent', caller, name, notes));
                const id = row.id as number;
                insertPlacement.run(id, laneId, rank, priority);
                if (input.tags !== undefined) tags.replace(id, input.tags);
                if (input.sources !== undefined) sources.replace(id, input.sources);
                insertEvent(id, 'created', []);
                bumpRevision.run();
                return detail(id);
            });
        },
        createTicket(input: Record<string, unknown>): CreatedTicket {
            const { title, body_md = '', sprint_id, priority_rank = null } = input;
            const name = ticketTitle(title);
            const notes = ticketNotes(body_md);
            const priority = priorityRank(priority_rank);
            return write(() => {
                const laneId = 'backlog';
                const rank = requiredRow(nextLaneRank.get(laneId)).rank as number;
                const row = requiredRow(insertTicket.get('manual', 'human', name, notes));
                const id = row.id as number;
                insertPlacement.run(id, laneId, rank, priority);
                if (sprint_id !== undefined && sprint_id !== null) sprints.assign(id, sprint_id);
                if (input.tags !== undefined) tags.replace(id, input.tags);
                if (input.sources !== undefined) sources.replace(id, input.sources);
                insertEvent(id, 'created', []);
                bumpRevision.run();
                return { key: `CPK:${id}`, row_version: row.row_version as number };
            });
        },
        deleteTicket(key: string, expectedRowVersion: unknown) {
            const id = ticketId(key);
            return write(() => {
                const previous = requireTask(id);
                if (!Number.isSafeInteger(expectedRowVersion)) {
                    throw new TaskBoardError('A ticket revision is required.');
                }
                if (expectedRowVersion !== previous.row_version) {
                    throw new TaskBoardError(
                        'This ticket changed since it was opened. Check the latest version.',
                        409,
                    );
                }
                softDeletePlacement.run(id);
                bumpLinkedPeers.run(id, id, id);
                insertEvent(id, 'edited', ['deleted']);
                bumpRevision.run();
                return { key: `CPK:${id}`, deleted: true };
            });
        },
        getTicket(key: string): TaskTicket {
            const id = ticketId(key);
            return read(() => detail(id));
        },
        getReportingTicket(key: string) {
            const id = ticketId(key);
            return read(() => {
                const task = readTicket.get(id);
                return task ? detail(id, task) : reportDetail(id);
            });
        },
        attachAgentChat(key: unknown, ref: unknown) {
            const id = ticketId(key);
            return write(() => {
                const isTask = !!readTicket.get(id);
                if (!isTask) reports.require(id);
                if (!isSessionId(ref)) throw new TaskBoardError('Invalid chat reference.');
                if (coverage.isCallerWindDownCompleted(ref)) {
                    throw new TaskBoardError(
                        'SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.',
                        409,
                    );
                }
                const attached = attachSession.run(id, ref).changes > 0;
                if (attached) {
                    bumpDetail.run(id);
                    if (isTask) bumpRevision.run();
                    insertEvent(id, 'edited', ['sessions']);
                }
                return { key: `CPK:${id}`, attached };
            });
        },
        commentAction(
            key: string,
            input: Record<string, unknown>,
            board: CommentBoard = 'task',
        ): TicketComments {
            const id = ticketId(key);
            return write(() => {
                const prior = commentTicket(id, board);
                const changed = comments.humanAction(id, input);
                return commentSnapshot(id, changed ? noteCommentChange(id, prior, board) : prior);
            });
        },
        draftComment(
            key: string,
            author: string,
            input: Record<string, unknown>,
            board?: CommentBoard,
        ) {
            const id = ticketId(key);
            return write(() => {
                if (coverage.isCallerWindDownCompleted(author)) {
                    throw new TaskBoardError(
                        'SHIFT_ENDED: Wind-down is complete for this shift. Stop calling Cockpit.',
                        409,
                    );
                }
                const targetBoard: CommentBoard =
                    board ?? (readTicket.get(id) ? 'task' : 'on_call');
                const prior = commentTicket(id, targetBoard);
                const result = comments.draft(id, author, input);
                if (result.changed) noteCommentChange(id, prior, targetBoard);
                return result.comment;
            });
        },
        updateTicket(key: string, changes: Record<string, unknown>): TaskTicket {
            const id = ticketId(key);
            return write(() => {
                const previous = requireTask(id);
                if (!Number.isSafeInteger(changes.expected_row_version)) {
                    throw new TaskBoardError('A ticket revision is required.');
                }
                if (changes.expected_row_version !== previous.row_version) {
                    throw new TaskBoardError(
                        'This ticket changed since it was opened. Check the latest version.',
                        409,
                    );
                }
                const title =
                    changes.title === undefined
                        ? (previous.title as string)
                        : ticketTitle(changes.title);
                const notes =
                    changes.body_md === undefined
                        ? (previous.body_md as string)
                        : ticketNotes(changes.body_md);
                const laneId =
                    changes.lane_id === undefined
                        ? (previous.lane_id as string)
                        : lane(changes.lane_id);
                const resolved =
                    changes.resolved === undefined ? previous.resolved === 1 : changes.resolved;
                const archived =
                    changes.archived === undefined ? previous.archived === 1 : changes.archived;
                const priority =
                    changes.priority_rank === undefined
                        ? (previous.priority_rank as PriorityRank | null)
                        : priorityRank(changes.priority_rank);
                if (typeof resolved !== 'boolean' || typeof archived !== 'boolean') {
                    throw new TaskBoardError('Ticket status and archive flags must be boolean.');
                }
                const fields = changedFieldNames(previous, {
                    title,
                    body_md: notes,
                    lane_id: laneId,
                    resolved: Number(resolved),
                    archived: Number(archived),
                    priority_rank: priority,
                });
                if (
                    changes.remove_sprint_id !== undefined &&
                    changes.remove_sprint_id === changes.sprint_id
                ) {
                    throw new TaskBoardError(
                        'A sprint cannot be added and removed in the same edit.',
                    );
                }
                const removed =
                    changes.remove_sprint_id !== undefined &&
                    sprints.clear(id, changes.remove_sprint_id);
                const assigned =
                    changes.sprint_id !== undefined &&
                    changes.sprint_id !== null &&
                    sprints.assign(id, changes.sprint_id);
                if (removed || assigned) fields.push('sprint_id');
                if (changes.tags !== undefined && tags.replace(id, changes.tags))
                    fields.push('tags');
                if (changes.sources !== undefined && sources.replace(id, changes.sources))
                    fields.push('sources');
                if (changes.links !== undefined && replaceLinks(id, changes.links))
                    fields.push('links');
                if (fields.length === 0) return detail(id, previous);
                const rank =
                    laneId === previous.lane_id
                        ? (previous.sort_rank as number)
                        : (requiredRow(nextLaneRank.get(laneId)).rank as number);
                updateContent.run(title, notes, Number(resolved), id);
                if (
                    fields.includes('lane_id') ||
                    fields.includes('archived') ||
                    fields.includes('priority_rank')
                ) {
                    updatePlacement.run(laneId, rank, priority, Number(archived), id);
                }
                insertEvent(id, 'edited', fields);
                bumpRevision.run();
                return detail(id);
            });
        },
        renameLane(id: string, value: unknown) {
            const name = requiredText(value, 60, 'Enter a lane name between 1 and 60 characters.');
            return write(() => {
                if (!findLane.get(id)) throw new TaskBoardError('Task board lane not found.', 404);
                if (updateLane.run(name, id, name).changes === 1) bumpRevision.run();
                return { id, name };
            });
        },
        createSprint(input: Record<string, unknown>) {
            return write(() => {
                const created = sprints.create(input);
                bumpRevision.run();
                return created;
            });
        },
        updateSprint(id: number, input: Record<string, unknown>) {
            return write(() => {
                const edited = sprints.update(id, input);
                bumpRevision.run();
                return edited;
            });
        },
        close() {
            database.close();
        },
    };
}
