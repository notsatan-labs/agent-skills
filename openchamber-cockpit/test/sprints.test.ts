import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('sprint coverage follows the saved timezone through the inclusive end date', (t) => {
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
});

test('overlapping timezone windows stay visible and stale edits cannot replace a sprint', (t) => {
    let now = new Date('2027-01-04T07:59:59.999Z');
    const board = openTaskBoard(':memory:', { now: () => now });
    t.after(() => board.close());
    const early = board.createSprint({
        name: 'Earlier sprint',
        starts_on: '2027-01-03',
        ends_on: '2027-01-03',
        timezone: 'America/Los_Angeles',
    });
    const next = board.createSprint({
        name: 'Next sprint',
        starts_on: '2027-01-04',
        ends_on: '2027-01-17',
        timezone: 'Asia/Tokyo',
    });
    const overlap = board.snapshot();
    assert.deepEqual(
        overlap.active_sprints.map(({ id }) => id),
        [next.id, early.id],
    );
    assert.equal(overlap.active_sprint_id, early.id);
    now = new Date('2027-01-04T08:00:00.000Z');
    assert.equal(board.snapshot().active_sprint_id, next.id);
    board.updateSprint(next.id, {
        ...next,
        name: 'New name',
        expected_row_version: next.row_version,
    });
    assert.throws(
        () =>
            board.updateSprint(next.id, {
                ...next,
                ends_on: '2027-01-19',
                expected_row_version: next.row_version,
            }),
        /sprint changed/i,
    );
    assert.equal(board.snapshot().sprints[0].name, 'New name');
    assert.equal(board.snapshot().sprints[0].ends_on, '2027-01-17');
});

test('sprints keep distinct memberships and show the live state of past tickets', (t) => {
    let now = new Date('2026-12-22T18:00:00Z');
    const board = openTaskBoard(':memory:', { now: () => now });
    t.after(() => board.close());
    const first = board.createSprint({
        name: 'First sprint',
        starts_on: '2026-12-21',
        ends_on: '2027-01-03',
        timezone: 'UTC',
    });
    const before = board.snapshot();
    assert.throws(
        () =>
            board.createTicket({
                title: 'Invalid sprint',
                sprint_id: 99,
            }),
        /sprint/i,
    );
    assert.deepEqual(board.snapshot(), before);
    const personal = board.createTicket({
        title: 'No sprint',
        sprint_id: null,
    });
    assert.equal(personal.key, 'CPK:1');
    const ticket = board.createTicket({
        title: 'In sprint',
        sprint_id: first.id,
    });
    assert.deepEqual(
        board.snapshot({ sprint_id: first.id }).tickets.map(({ key }) => key),
        [ticket.key],
    );

    now = new Date('2027-01-05T18:00:00Z');
    const second = board.createSprint({
        name: 'Second sprint',
        starts_on: '2027-01-04',
        ends_on: '2027-01-17',
        timezone: 'UTC',
    });
    const edited = board.updateTicket(ticket.key, {
        expected_row_version: ticket.row_version,
        sprint_id: second.id,
        resolved: true,
        lane_id: 'review',
    });
    assert.deepEqual(edited.sprints.map(({ id }) => id).sort(), [first.id, second.id]);
    assert.deepEqual(
        board
            .snapshot({ sprint_id: first.id })
            .tickets.map(({ key, resolved, lane_id }) => ({ key, resolved, lane_id })),
        [{ key: ticket.key, resolved: true, lane_id: 'review' }],
    );
    const cleared = board.updateTicket(ticket.key, {
        expected_row_version: edited.row_version,
        remove_sprint_id: first.id,
        sprint_id: second.id,
    });
    assert.deepEqual(
        cleared.sprints.map(({ id }) => id),
        [second.id],
    );
    assert.deepEqual(board.snapshot({ sprint_id: first.id }).tickets, []);
    const beforeNoOp = board.snapshot();
    assert.deepEqual(
        board.updateTicket(ticket.key, {
            expected_row_version: cleared.row_version,
            remove_sprint_id: first.id,
        }),
        cleared,
    );
    assert.throws(
        () =>
            board.updateTicket(ticket.key, {
                expected_row_version: cleared.row_version,
                remove_sprint_id: 999,
            }),
        /Sprint not found/,
    );
    assert.deepEqual(board.snapshot(), beforeNoOp);
});
