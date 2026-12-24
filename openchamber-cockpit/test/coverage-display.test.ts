import assert from 'node:assert/strict';
import test from 'node:test';
import { coverageClock } from '../panel/coverage-clock.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('the dashboard selects an unexpired confirmed window and omits unconfirmed shifts', (t) => {
    let now = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(now) });
    t.after(() => board.close());
    assert.deepEqual(board.coverageDisplay(), { revision: 0, window: null });
    const id = '5f501cd3-a965-44f3-beb2-9653bb38df02';
    const window = board.reserveCoverage(
        id,
        {
            mode: 'business_hours',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-02',
            ends_at_time: '17:00',
        },
        { projectId: 'openchamber:chats', model: 'fixture/model', promptDigest: 'a'.repeat(64) },
    );
    assert.equal(board.coverageDisplay().window, null);
    const first = window.shifts[0];
    board.claimCoverageLauncher(first.id);
    assert.equal(board.coverageDisplay().window, null);
    board.confirmCoverageLauncher(first.id, {
        taskId: 'confirmed-shift',
        nextRunAt: first.starts_at,
    });
    const visible = board.coverageDisplay();
    assert.equal(visible.window?.id, id);
    assert.deepEqual(visible.window?.shifts, [
        { starts_at: first.starts_at, ends_at: first.ends_at },
    ]);
    assert.doesNotMatch(JSON.stringify(visible), /confirmed-shift|fixture\/model/);
    now = window.ends_at;
    assert.equal(board.coverageDisplay().window, null);
    assert.equal(board.getCoverage(id).shifts[0].native_task_id, 'confirmed-shift');
});

test('the daily ring follows the saved timezone at cutoff and at local midnight', () => {
    const window = {
        id: 'fixture',
        mode: 'business_hours' as const,
        timezone: 'America/New_York',
        starts_at: Date.parse('2027-01-01T14:00Z'),
        ends_at: Date.parse('2027-01-02T22:00Z'),
        shifts: [
            {
                starts_at: Date.parse('2027-01-01T14:00Z'),
                ends_at: Date.parse('2027-01-01T22:00Z'),
            },
            {
                starts_at: Date.parse('2027-01-02T14:00Z'),
                ends_at: Date.parse('2027-01-02T22:00Z'),
            },
        ],
    };
    assert.deepEqual(coverageClock(window, Date.parse('2027-01-01T18:40Z')), {
        elapsed: 7 / 12,
        label: '',
        value: '03:20',
    });
    assert.deepEqual(coverageClock(window, Date.parse('2027-01-01T22:00Z')), {
        elapsed: 1,
        label: 'On-call starts in',
        value: '16:00',
    });
    assert.deepEqual(coverageClock(window, Date.parse('2027-01-02T05:00Z')), {
        elapsed: 0,
        label: 'On-call starts in',
        value: '09:00',
    });
});

test('the continuous ring measures the complete interval across a clock change', () => {
    const starts_at = Date.parse('2027-03-13T05:00Z');
    const ends_at = Date.parse('2027-03-15T04:00Z');
    assert.deepEqual(
        coverageClock(
            {
                id: 'fixture',
                mode: 'continuous',
                timezone: 'America/New_York',
                starts_at,
                ends_at,
                shifts: [{ starts_at, ends_at }],
            },
            Date.parse('2027-03-14T05:00Z'),
        ),
        {
            elapsed: 24 / 47,
            label: 'You’re',
            value: 'On-Call',
        },
    );
});
