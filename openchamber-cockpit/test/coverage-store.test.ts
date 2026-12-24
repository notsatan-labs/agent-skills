import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';
import { defer, tempCockpit } from './helpers.ts';

test('restarting preserves the Start now reservation and single-write confirmation', (t) => {
    const { dbPath } = tempCockpit(t, 'cockpit-coverage-');
    const id = 'c122ce18-a692-477c-a0d3-1bfe637aa6f5';
    const window = {
        mode: 'continuous',
        date_range: true,
        starts_now: true,
        ends_on: '2026-11-02',
        ends_at_time: '08:00',
        timezone: 'America/New_York',
    };
    const target = {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: 'a'.repeat(64),
    };
    const initial = openTaskBoard(dbPath, { now: () => new Date('2026-11-01T04:30:29Z') });
    let shiftId: number;
    try {
        const saved = initial.reserveCoverage(id, window, target);
        shiftId = saved.shifts[0].id;
        assert.equal(initial.claimCoverageLauncher(shiftId), true);
        initial.noteCoverageAcknowledgment(shiftId, 'owned-task');
    } finally {
        initial.close();
    }

    const reopened = openTaskBoard(dbPath, { now: () => new Date('2026-11-01T04:31:44Z') });
    defer(t, () => reopened.close());
    assert.equal(reopened.claimCoverageLauncher(shiftId), false);
    assert.throws(
        () => reopened.reserveCoverage(id, { ...window, ends_at_time: '08:01' }, target),
        { status: 409 },
    );
    const receipt = { taskId: 'owned-task', nextRunAt: Date.parse('2026-11-01T04:32:00Z') };
    assert.throws(
        () => reopened.confirmCoverageLauncher(shiftId, { ...receipt, taskId: 'wrong-task' }),
        { status: 409 },
    );
    assert.equal(reopened.confirmCoverageLauncher(shiftId, receipt), true);
    assert.equal(reopened.confirmCoverageLauncher(shiftId, receipt), false);
    assert.equal(reopened.getCoverage(id).shifts[0].native_task_id, 'owned-task');
});

test('coverageDisplay selects an unexpired confirmed window and omits private launcher details', (t) => {
    let now = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(now) });
    t.after(() => board.close());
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
    board.confirmCoverageLauncher(first.id, {
        taskId: 'confirmed-shift',
        nextRunAt: first.starts_at,
    });
    const visible = board.coverageDisplay();
    assert.equal(visible.window?.id, id);
    assert.equal(visible.window?.shifts.length, 1);
    assert.doesNotMatch(JSON.stringify(visible), /confirmed-shift|fixture\/model/);
    now = window.ends_at;
    assert.equal(board.coverageDisplay().window, null);
});
