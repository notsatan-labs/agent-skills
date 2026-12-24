import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('sprint coverage follows the saved timezone and rejects stale edits', (t) => {
    let now = new Date('2027-01-04T07:59:59.999Z');
    const board = openTaskBoard(':memory:', { now: () => now });
    t.after(() => board.close());
    const sprint = board.createSprint({
        name: 'First sprint',
        starts_on: '2026-12-21',
        ends_on: '2027-01-03',
        timezone: 'America/Los_Angeles',
    });
    assert.equal(board.snapshot().active_sprint_id, sprint.id);
    now = new Date('2027-01-04T08:00:00.000Z');
    assert.equal(board.snapshot().active_sprint_id, null);

    board.updateSprint(sprint.id, {
        ...sprint,
        name: 'Renamed sprint',
        expected_row_version: sprint.row_version,
    });
    assert.throws(
        () =>
            board.updateSprint(sprint.id, {
                ...sprint,
                ends_on: '2027-01-10',
                expected_row_version: sprint.row_version,
            }),
        /sprint changed/i,
    );
    assert.equal(board.snapshot().sprints[0].name, 'Renamed sprint');
});

test('sprints keep distinct memberships and show live state of past tickets', (t) => {
    const board = openTaskBoard(':memory:', { now: () => new Date('2026-12-22T18:00:00Z') });
    t.after(() => board.close());
    const first = board.createSprint({
        name: 'First sprint',
        starts_on: '2026-12-21',
        ends_on: '2027-01-03',
        timezone: 'UTC',
    });
    const second = board.createSprint({
        name: 'Second sprint',
        starts_on: '2027-01-04',
        ends_on: '2027-01-17',
        timezone: 'UTC',
    });
    const ticket = board.createTicket({ title: 'In sprint', sprint_id: first.id });
    assert.deepEqual(
        board.snapshot({ sprint_id: first.id }).tickets.map(({ key }) => key),
        [ticket.key],
    );
    const edited = board.updateTicket(ticket.key, {
        expected_row_version: ticket.row_version,
        sprint_id: second.id,
        resolved: true,
        lane_id: 'review',
    });
    assert.deepEqual(edited.sprints.map(({ id }) => id).sort(), [first.id, second.id]);
    assert.equal(board.snapshot({ sprint_id: first.id }).tickets[0].resolved, true);

    const cleared = board.updateTicket(ticket.key, {
        expected_row_version: edited.row_version,
        remove_sprint_id: first.id,
    });
    assert.deepEqual(
        cleared.sprints.map(({ id }) => id),
        [second.id],
    );
    assert.deepEqual(board.snapshot({ sprint_id: first.id }).tickets, []);
});
