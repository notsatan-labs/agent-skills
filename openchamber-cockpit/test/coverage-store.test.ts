import assert from 'node:assert/strict';
import test from 'node:test';
import { planFutureLaunchers } from '../service/coverage-store.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { defer, seedConfirmedCoverage, tempCockpit } from './helpers.ts';

test('coverageDisplay selects an unexpired window, omits private launcher details, and survives reopen', (t) => {
    const { dbPath } = tempCockpit(t, 'cockpit-coverage-');
    let now = Date.parse('2027-01-01T08:00Z');
    const id = '5f501cd3-a965-44f3-beb2-9653bb38df02';
    const initial = openTaskBoard(dbPath, { now: () => new Date(now) });
    try {
        seedConfirmedCoverage(initial, id);
    } finally {
        initial.close();
    }

    const reopened = openTaskBoard(dbPath, { now: () => new Date(now) });
    defer(t, () => reopened.close());
    const visible = reopened.coverageDisplay();
    assert.equal(visible.window?.id, id);
    assert.equal(visible.window?.shifts.length, 2);
    assert.doesNotMatch(JSON.stringify(visible), /launcher-1|fixture\/model/);
    assert.equal(reopened.coverageSetup().previous?.starts_on, '2027-01-01');

    now = Date.parse('2027-01-02T17:00Z');
    assert.equal(reopened.coverageDisplay().window, null);
});

test('planFutureLaunchers keeps exact starts, reuses moved tasks, and blocks active-shift overlap', () => {
    const hour = 60 * 60_000;
    const now = Date.parse('2027-01-01T08:00Z');
    const first = now + hour;
    const next = first + 24 * hour;
    const base = {
        window_id: 'w',
        mode: 'business_hours' as const,
        timezone: 'UTC',
        launcher_name: 'l',
        disabled_at: null,
        lead_session_id: null,
        lead_registered_at: null,
        wind_down_task_id: null,
        ended_at: null,
        wind_down_requested_at: null,
        wind_down_completed_at: null,
        sessions_stopped_at: null,
    };
    const saved = [
        {
            ...base,
            id: 1,
            occurrence: 1,
            starts_at: first,
            ends_at: first + 8 * hour,
            effective_ends_at: first + 8 * hour,
            native_task_id: 'first',
        },
        {
            ...base,
            id: 2,
            occurrence: 2,
            starts_at: next,
            ends_at: next + 8 * hour,
            effective_ends_at: next + 8 * hour,
            native_task_id: 'second',
        },
    ];
    const diff = planFutureLaunchers(
        saved,
        [
            { starts_at: first + 30 * 60_000, ends_at: first + 8 * hour },
            { starts_at: next, ends_at: next + 7 * hour },
        ],
        now,
    );
    assert.equal(diff.move.length, 1);
    assert.equal(diff.move[0].shift.native_task_id, 'first');
    assert.equal(diff.keep.length, 1);
    assert.equal(diff.keep[0].shift.native_task_id, 'second');

    const active = {
        ...saved[0],
        starts_at: now - hour,
        ends_at: now + hour,
        effective_ends_at: now + hour,
    };
    assert.throws(
        () =>
            planFutureLaunchers(
                [active],
                [{ starts_at: now + hour / 2, ends_at: now + 2 * hour }],
                now,
            ),
        { status: 409 },
    );
});
