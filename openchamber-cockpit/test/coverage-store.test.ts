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
        starts_now: true,
        ends_on: '2026-11-02',
        ends_at_time: '08:00',
        timezone: 'America/New_York',
    };
    const target = {
        projectId: 'fixture-project',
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
        projectId: 'fixture-project',
        model: 'fixture/model',
        promptDigest: 'a'.repeat(64),
    };
    const input = {
        mode: 'business_hours',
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

test('monthly coverage reserves the selected window and exactly three local-time repeats', (t) => {
    let now = new Date('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => now });
    t.after(() => board.close());
    const id = '6bc6c3a1-4543-4c51-8d45-c1da74213f34';
    const target = {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: 'a'.repeat(64),
    };
    const input = {
        mode: 'continuous',
        timezone: 'America/New_York',
        starts_on: '2027-01-31',
        starts_at_time: '10:00',
        ends_on: '2027-01-31',
        ends_at_time: '14:00',
        repeat: true,
    };
    const saved = board.reserveCoverage(id, input, target);
    assert.equal(saved.repeat, true);
    assert.equal(saved.ends_on, '2027-01-31');
    assert.equal(saved.ends_at, Date.parse('2027-04-30T18:00Z'));
    assert.deepEqual(
        saved.shifts.map(({ starts_at, ends_at }) => [starts_at, ends_at]),
        [
            [Date.parse('2027-01-31T15:00Z'), Date.parse('2027-01-31T19:00Z')],
            [Date.parse('2027-02-28T15:00Z'), Date.parse('2027-02-28T19:00Z')],
            [Date.parse('2027-03-31T14:00Z'), Date.parse('2027-03-31T18:00Z')],
            [Date.parse('2027-04-30T14:00Z'), Date.parse('2027-04-30T18:00Z')],
        ],
    );
    assert.equal(board.reserveCoverage(id, input, target).shifts.length, 4);
    assert.throws(() => board.reserveCoverage(id, { ...input, repeat: false }, target), {
        status: 409,
    });

    const gap = board.reserveCoverage(
        '50211c08-40db-4d71-a5e1-c9228fad86e4',
        { ...input, starts_on: '2027-02-10', ends_on: '2027-02-10', repeat: false },
        target,
    );
    assert.equal(gap.shifts.length, 1);
    assert.throws(
        () =>
            board.reserveCoverage(
                '070c5752-976b-4083-8a26-a2ddf2e82aad',
                { ...input, starts_on: '2027-02-28', ends_on: '2027-02-28', repeat: false },
                target,
            ),
        { status: 409 },
    );

    for (const [index, shift] of saved.shifts.entries()) {
        board.claimCoverageLauncher(shift.id);
        board.confirmCoverageLauncher(shift.id, {
            taskId: `monthly-${index}`,
            nextRunAt: shift.starts_at,
        });
    }
    now = new Date('2027-02-01T08:00Z');
    assert.equal(board.coverageDisplay().window?.repeat, true);
    const [gapShift] = gap.shifts;
    board.claimCoverageLauncher(gapShift.id);
    board.confirmCoverageLauncher(gapShift.id, {
        taskId: 'gap-shift',
        nextRunAt: gapShift.starts_at,
    });
    assert.equal(board.coverageDisplay().window?.id, gap.id);

    const retained = board.reserveCoverageEdit(id, saved.revision, input);
    assert.deepEqual(board.getCoverageEdit(id)?.actions, []);
    assert.equal(board.publishCoverageEdit(id, retained), true);
    assert.deepEqual(
        board
            .getCoverage(id)
            .shifts.map(({ starts_at, native_task_id }) => [starts_at, native_task_id]),
        saved.shifts.slice(1).map(({ starts_at }, index) => [starts_at, `monthly-${index + 1}`]),
    );
    for (const repeat of [false, true]) {
        assert.throws(
            () =>
                board.reserveCoverageEdit(id, retained, {
                    ...input,
                    ends_on: '2027-02-05',
                    repeat,
                }),
            /already started/,
        );
        assert.equal(board.getCoverageEdit(id), null);
    }

    const edit = board.reserveCoverageEdit(id, retained, { ...input, repeat: false });
    assert.equal(board.getCoverageEdit(id)?.repeat, false);
    assert.equal(board.getCoverageEdit(id)?.revision, edit);
    assert.deepEqual(
        board.getCoverageEdit(id)?.actions.map(({ kind }) => kind),
        ['disable', 'disable', 'disable'],
    );
});

test('overlapping monthly windows cannot be reserved', (t) => {
    const board = openTaskBoard(':memory:', { now: () => new Date('2027-01-01T00:00Z') });
    t.after(() => board.close());
    const id = '5f501cd3-a965-44f3-beb2-9653bb38df02';
    assert.throws(
        () =>
            board.reserveCoverage(
                id,
                {
                    mode: 'continuous',
                    timezone: 'UTC',
                    starts_on: '2027-01-02',
                    starts_at_time: '09:00',
                    ends_on: '2027-02-03',
                    ends_at_time: '17:00',
                    repeat: true,
                },
                {
                    projectId: 'openchamber:chats',
                    model: 'fixture/model',
                    promptDigest: 'c'.repeat(64),
                },
            ),
        /overlap/,
    );
    assert.throws(() => board.getCoverage(id), { status: 404 });
});
