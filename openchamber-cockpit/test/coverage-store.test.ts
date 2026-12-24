import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('restarting preserves the Start now reservation and never grants a second native write', (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'cockpit-coverage-'));
    const path = join(directory, 'board.sqlite');
    t.after(() => rmSync(directory, { recursive: true, force: true }));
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
    const initial = openTaskBoard(path, { now: () => new Date('2026-11-01T04:30:29Z') });
    let shiftId: number;
    try {
        initial.createTicket({ title: 'Existing work' });
        const saved = initial.reserveCoverage(id, window, target);
        assert.equal(saved.mode, 'continuous');
        assert.equal(saved.starts_at_time, '00:32');
        assert.equal(saved.shifts.length, 1);
        const shift = saved.shifts[0];
        assert.equal(shift.starts_at, Date.parse('2026-11-01T04:32:00Z'));
        assert.equal(shift.ends_at, Date.parse('2026-11-02T13:00:00Z'));
        assert.equal(initial.claimCoverageLauncher(shift.id), true);
        initial.noteCoverageAcknowledgment(shift.id, 'owned-task');
        shiftId = shift.id;
    } finally {
        initial.close();
    }
    const reopened = openTaskBoard(path, { now: () => new Date('2026-11-01T04:31:44Z') });
    t.after(() => reopened.close());
    const saved = reopened.reserveCoverage(id, window, target);
    assert.equal(saved.shifts[0].starts_at, Date.parse('2026-11-01T04:32:00Z'));
    assert.equal(saved.shifts[0].attempted_at, Date.parse('2026-11-01T04:30:29Z'));
    assert.equal(saved.shifts[0].native_task_id, null);
    assert.equal(saved.shifts[0].acknowledged, 1);
    assert.equal(saved.shifts[0].acknowledged_task_id, 'owned-task');
    assert.equal(reopened.claimCoverageLauncher(shiftId), false);
    assert.throws(
        () => reopened.reserveCoverage(id, { ...window, ends_at_time: '08:01' }, target),
        { status: 409 },
    );
    assert.throws(
        () =>
            reopened.confirmCoverageLauncher(shiftId, {
                taskId: 'owned-task',
                nextRunAt: Date.parse('2026-11-01T04:33:00Z'),
            }),
        { status: 409 },
    );
    const receipt = { taskId: 'owned-task', nextRunAt: Date.parse('2026-11-01T04:32:00Z') };
    assert.throws(
        () => reopened.confirmCoverageLauncher(shiftId, { ...receipt, taskId: 'lookalike-task' }),
        { status: 409 },
    );
    assert.equal(reopened.confirmCoverageLauncher(shiftId, receipt), true);
    assert.equal(reopened.confirmCoverageLauncher(shiftId, receipt), false);
    const verified = reopened.getCoverage(id).shifts[0];
    assert.equal(verified.native_task_id, receipt.taskId);
    assert.equal(verified.next_run_at, receipt.nextRunAt);
    assert.equal(reopened.snapshot().tickets[0].title, 'Existing work');
});

test('an oversized daily reservation leaves no partially materialized window', (t) => {
    const board = openTaskBoard(':memory:', { now: () => new Date('2027-01-01T00:00:00Z') });
    t.after(() => board.close());
    const id = '2ade775d-bb50-4556-90fc-b6e99ed05361';
    const target = {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: 'a'.repeat(64),
    };
    const input = {
        mode: 'business_hours',
        date_range: true,
        starts_on: '2027-01-02',
        starts_at_time: '09:00',
        ends_on: '2028-01-04',
        ends_at_time: '17:00',
        timezone: 'UTC',
    };
    assert.throws(() => board.reserveCoverage(id, input, target), { status: 400 });
    assert.throws(() => board.getCoverage(id), { status: 404 });
    const ordinary = board.reserveCoverage(id, { ...input, ends_on: '2027-01-05' }, target);
    assert.equal(ordinary.shifts.length, 4);
});
