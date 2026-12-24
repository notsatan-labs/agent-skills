import type { DatabaseSync } from 'node:sqlite';
import type { ActiveSprint, Sprint, SprintDraft } from '../contracts.ts';
import { parseCalendarDate, timezoneFormatter } from './coverage-plan.ts';
import { requirePositiveInt } from './coverage-store.ts';
import { TaskBoardError } from './task-board-error.ts';

const DAY = 86_400_000;
const SPRINT_COLUMNS = 'id, name, starts_on, ends_on, timezone, row_version';

function sprintFields(input: Record<string, unknown>): SprintDraft {
    const { name, timezone } = input;
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed || trimmed.length > 60 || (typeof name === 'string' && name.includes('\0'))) {
        throw new TaskBoardError('Enter a sprint name between 1 and 60 characters.');
    }
    const startsOn = parseCalendarDate(
        input.starts_on,
        'Enter dates as YYYY-MM-DD.',
        'Choose a valid calendar date.',
    );
    const endsOn = parseCalendarDate(
        input.ends_on,
        'Enter dates as YYYY-MM-DD.',
        'Choose a valid calendar date.',
    );
    if (endsOn < startsOn)
        throw new TaskBoardError('The sprint must end on or after its start date.');
    const zone = timezoneFormatter(timezone, 'Choose a valid sprint timezone.').resolvedOptions()
        .timeZone;
    return { name: trimmed, starts_on: startsOn, ends_on: endsOn, timezone: zone };
}

export function activeSprints(sprints: Sprint[], now: Date): ActiveSprint[] {
    const dates = new Map<string, string>();
    const active: ActiveSprint[] = [];
    for (const sprint of sprints) {
        let today = dates.get(sprint.timezone);
        if (today === undefined) {
            const parts = Object.fromEntries(
                timezoneFormatter(sprint.timezone, 'Choose a valid sprint timezone.')
                    .formatToParts(now)
                    .map(({ type, value }) => [type, value]),
            );
            today = `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
            dates.set(sprint.timezone, today);
        }
        if (sprint.starts_on <= today && today <= sprint.ends_on) {
            const start = Date.parse(sprint.starts_on);
            active.push({
                id: sprint.id,
                day: (Date.parse(today) - start) / DAY + 1,
                length: (Date.parse(sprint.ends_on) - start) / DAY + 1,
            });
        }
    }
    return active;
}

export function prepareSprintStore(database: DatabaseSync) {
    const readAll = database.prepare(
        `SELECT ${SPRINT_COLUMNS} FROM sprints ORDER BY starts_on DESC, id DESC`,
    );
    const readOne = database.prepare(`SELECT ${SPRINT_COLUMNS} FROM sprints WHERE id = ?`);
    const readTicketSprints = database.prepare(`
        SELECT sprints.id, sprints.name, sprints.starts_on, sprints.ends_on, sprints.timezone, sprints.row_version
        FROM sprint_memberships AS membership JOIN sprints ON sprints.id = membership.sprint_id
        WHERE membership.ticket_id = ?
        ORDER BY sprints.starts_on DESC, sprints.id DESC
    `);
    const readMemberships = database.prepare(
        'SELECT ticket_id, sprint_id FROM sprint_memberships ORDER BY ticket_id, sprint_id',
    );
    const insert = database.prepare(`
        INSERT INTO sprints(name, starts_on, ends_on, timezone) VALUES (?, ?, ?, ?)
        RETURNING ${SPRINT_COLUMNS}
    `);
    const edit = database.prepare(`
        UPDATE sprints
        SET name = ?, starts_on = ?, ends_on = ?, timezone = ?, row_version = row_version + 1
        WHERE id = ?
        RETURNING ${SPRINT_COLUMNS}
    `);
    const assign = database.prepare(`
        INSERT INTO sprint_memberships(ticket_id, sprint_id) VALUES (?, ?)
        ON CONFLICT(ticket_id, sprint_id) DO NOTHING
    `);
    const remove = database.prepare(
        'DELETE FROM sprint_memberships WHERE ticket_id = ? AND sprint_id = ?',
    );

    function requireSprint(id: unknown): Sprint {
        const sprintId = requirePositiveInt(id, 'Choose a sprint from the Task board.');
        const row = readOne.get(sprintId) as unknown as Sprint | undefined;
        if (!row) throw new TaskBoardError('Sprint not found.', 404);
        return { ...row };
    }

    return {
        all: () => readAll.all().map((row) => ({ ...(row as unknown as Sprint) })),
        require: requireSprint,
        forTicket: (id: number) =>
            readTicketSprints.all(id).map((row) => ({ ...(row as unknown as Sprint) })),
        membershipIds() {
            const memberships = new Map<number, number[]>();
            for (const row of readMemberships.all()) {
                const ticketId = row.ticket_id as number;
                const sprintId = row.sprint_id as number;
                const existing = memberships.get(ticketId);
                if (existing) existing.push(sprintId);
                else memberships.set(ticketId, [sprintId]);
            }
            return memberships;
        },
        create(input: Record<string, unknown>): Sprint {
            const { name, starts_on, ends_on, timezone } = sprintFields(input);
            const row = insert.get(name, starts_on, ends_on, timezone) as unknown as
                | Sprint
                | undefined;
            if (!row) throw new Error('The database did not return the new sprint.');
            return { ...row };
        },
        update(id: unknown, input: Record<string, unknown>): Sprint {
            const previous = requireSprint(id);
            if (!Number.isSafeInteger(input.expected_row_version)) {
                throw new TaskBoardError('A sprint revision is required.');
            }
            if (input.expected_row_version !== previous.row_version) {
                throw new TaskBoardError(
                    'This sprint changed. Refresh the board before editing it again.',
                    409,
                );
            }
            const { name, starts_on, ends_on, timezone } = sprintFields(input);
            const row = edit.get(name, starts_on, ends_on, timezone, previous.id) as unknown as
                | Sprint
                | undefined;
            if (!row) throw new Error('The database did not return the updated sprint.');
            return { ...row };
        },
        assign(ticketId: number, sprintId: unknown): boolean {
            return assign.run(ticketId, requireSprint(sprintId).id).changes === 1;
        },
        clear(ticketId: number, sprintId: unknown): boolean {
            return remove.run(ticketId, requireSprint(sprintId).id).changes === 1;
        },
    };
}
