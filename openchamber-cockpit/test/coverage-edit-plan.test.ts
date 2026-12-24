import assert from 'node:assert/strict';
import test from 'node:test';
import { planFutureLaunchers } from '../service/coverage-edit-store.ts';

const hour = 60 * 60_000;
const now = Date.parse('2027-01-01T08:00Z');
const first = now + hour;
const next = first + 24 * hour;
const saved = [
    {
        starts_at: first,
        ends_at: first + 8 * hour,
        effective_ends_at: first + 8 * hour,
        native_task_id: 'first',
        attempted_at: now - hour,
    },
    {
        starts_at: next,
        ends_at: next + 8 * hour,
        effective_ends_at: next + 8 * hour,
        native_task_id: 'second',
        attempted_at: now - hour,
    },
];

test('coverage edits retain exact starts before reusing an owned task for a moved start', () => {
    const shifts = [
        { starts_at: first + 30 * 60_000, ends_at: first + 8 * hour },
        { starts_at: next, ends_at: next + 7 * hour },
    ];
    const plan = planFutureLaunchers(saved, shifts, now);
    assert.deepEqual(
        plan.shifts.map(({ action, prior }) => [action, prior?.native_task_id]),
        [
            ['move', 'first'],
            ['keep', 'second'],
        ],
    );
    assert.deepEqual(plan.disable, []);
});

test('an unmatched unsent occurrence does not need a native disable', () => {
    const adding = next + 24 * hour;
    const unsent = { ...saved[1], native_task_id: null, attempted_at: null };
    const removed = {
        ...saved[0],
        starts_at: adding + 24 * hour,
        ends_at: adding + 25 * hour,
        effective_ends_at: adding + 25 * hour,
        native_task_id: 'removed',
    };
    const plan = planFutureLaunchers([saved[0], unsent, removed], [saved[0]], now);
    assert.equal(plan.shifts[0].action, 'keep');
    assert.deepEqual(
        plan.disable.map(({ native_task_id }) => native_task_id),
        ['removed'],
    );
});

test('a future launcher cannot overlap the retained active shift', () => {
    const active = {
        starts_at: now - hour,
        ends_at: now + hour,
        effective_ends_at: now + hour,
        native_task_id: 'active',
        attempted_at: now - 2 * hour,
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
    const plan = planFutureLaunchers(
        [active],
        [{ starts_at: active.ends_at, ends_at: active.ends_at + hour }],
        now,
    );
    assert.equal(plan.shifts[0].action, 'arm');
    assert.deepEqual(plan.disable, []);
});

test('an imminent or unconfirmed launcher blocks a native write for the edit', () => {
    const moved = [{ starts_at: next, ends_at: next + hour }];
    const imminent = { ...saved[0], starts_at: now + 9000 };
    assert.throws(() => planFutureLaunchers([imminent], moved, now), { status: 409 });
    const unconfirmed = { ...saved[0], native_task_id: null };
    assert.throws(() => planFutureLaunchers([unconfirmed], moved, now), { status: 409 });
    assert.throws(() => planFutureLaunchers([unconfirmed], moved, first + 60_000), { status: 409 });
    assert.throws(
        () => planFutureLaunchers(saved, [{ starts_at: now, ends_at: now + hour }], now),
        { status: 400 },
    );
});

test('a kept launcher cannot outlive its proposed cutoff and overlap the next launch', () => {
    const continuous = {
        ...saved[0],
        ends_at: next + 8 * hour,
        effective_ends_at: next + 8 * hour,
    };
    assert.throws(
        () =>
            planFutureLaunchers(
                [continuous],
                [
                    { starts_at: first, ends_at: first + 8 * hour },
                    { starts_at: next, ends_at: next + 8 * hour },
                ],
                now,
            ),
        { status: 409 },
    );
});
