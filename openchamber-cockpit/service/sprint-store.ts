import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { ActiveSprint, Sprint, SprintDraft } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

const DAY = 86_400_000;

function calendarDate(value: unknown): string {
    if (
        typeof value !== 'string' ||
        !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ||
        value.startsWith('0000')
    ) {
        throw new TaskBoardError('Enter dates as YYYY-MM-DD.');
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new TaskBoardError('Choose a valid calendar date.');
    }
    return value;
}

function datesInTimezone(timeZone: string) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        calendar: 'iso8601',
        numberingSystem: 'latn',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
}

function sprintFields(input: Record<string, unknown>): SprintDraft {
    const { name, timezone } = input;
    if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.trim().length > 60 ||
        name.includes('\0')
    ) {
        throw new TaskBoardError('Enter a sprint name between 1 and 60 characters.');
    }
    const startsOn = calendarDate(input.starts_on);
    const endsOn = calendarDate(input.ends_on);
    if (endsOn < startsOn)
        throw new TaskBoardError('The sprint must end on or after its start date.');
    if (
        typeof timezone !== 'string' ||
        !timezone ||
        timezone.length > 100 ||
        /^[+-]/.test(timezone)
    ) {
        throw new TaskBoardError('Choose a valid sprint timezone.');
    }
    try {
        const zone = datesInTimezone(timezone).resolvedOptions().timeZone;
        return { name: name.trim(), starts_on: startsOn, ends_on: endsOn, timezone: zone };
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        throw new TaskBoardError('Choose a valid sprint timezone.');
    }
}

function sprintRow(row: Record<string, SQLOutputValue>): Sprint {
    return {
        id: row.id as number,
        name: row.name as string,
        starts_on: row.starts_on as string,
        ends_on: row.ends_on as string,
        timezone: row.timezone as string,
        row_version: row.row_version as number,
    };
}

export function activeSprints(sprints: Sprint[], now: Date): ActiveSprint[] {
    const dates = new Map<string, string>();
    const active: ActiveSprint[] = [];
    for (const sprint of sprints) {
        let today = dates.get(sprint.timezone);
        if (today === undefined) {
            const parts = Object.fromEntries(
                datesInTimezone(sprint.timezone)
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
        'SELECT id, name, starts_on, ends_on, timezone, row_version FROM sprints ORDER BY starts_on DESC, id DESC',
    );
    const readOne = database.prepare(
        'SELECT id, name, starts_on, ends_on, timezone, row_version FROM sprints WHERE id = ?',
    );
    const readTicketSprints = database.prepare(`
        SELECT sprints.id, sprints.name, sprints.starts_on, sprints.ends_on, sprints.timezone, sprints.row_version
        FROM sprint_memberships AS membership JOIN sprints ON sprints.id = membership.sprint_id
        WHERE membership.ticket_id = ? AND membership.removed_at IS NULL
        ORDER BY sprints.starts_on DESC, sprints.id DESC
    `);
    const readMemberships = database.prepare(
        'SELECT ticket_id, sprint_id FROM sprint_memberships WHERE removed_at IS NULL',
    );
    const insert = database.prepare(`
        INSERT INTO sprints(name, starts_on, ends_on, timezone) VALUES (?, ?, ?, ?)
        RETURNING id, name, starts_on, ends_on, timezone, row_version
    `);
    const edit = database.prepare(`
        UPDATE sprints
        SET name = ?, starts_on = ?, ends_on = ?, timezone = ?, row_version = row_version + 1
        WHERE id = ?
        RETURNING id, name, starts_on, ends_on, timezone, row_version
    `);
    const assign = database.prepare(`
        INSERT INTO sprint_memberships(ticket_id, sprint_id) VALUES (?, ?)
        ON CONFLICT(ticket_id, sprint_id) DO UPDATE SET removed_at = NULL
        WHERE sprint_memberships.removed_at IS NOT NULL
    `);
    const remove = database.prepare(`
        UPDATE sprint_memberships SET removed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
        WHERE ticket_id = ? AND sprint_id = ? AND removed_at IS NULL
    `);

    function requireSprint(id: unknown): Sprint {
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
            throw new TaskBoardError('Choose a sprint from the Task board.');
        }
        const row = readOne.get(id);
        if (!row) throw new TaskBoardError('Sprint not found.', 404);
        return sprintRow(row);
    }

    return {
        all: () => readAll.all().map(sprintRow),
        require: requireSprint,
        forTicket: (id: number) => readTicketSprints.all(id).map(sprintRow),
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
            const row = insert.get(name, starts_on, ends_on, timezone);
            if (!row) throw new Error('The database did not return the new sprint.');
            return sprintRow(row);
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
            const row = edit.get(name, starts_on, ends_on, timezone, previous.id);
            if (!row) throw new Error('The database did not return the updated sprint.');
            return sprintRow(row);
        },
        assign(ticketId: number, sprintId: unknown): boolean {
            const sprint = requireSprint(sprintId);
            return assign.run(ticketId, sprint.id).changes === 1;
        },
        clear(ticketId: number, sprintId: unknown): boolean {
            return remove.run(ticketId, requireSprint(sprintId).id).changes === 1;
        },
    };
}
