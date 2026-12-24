import assert from 'node:assert/strict';
import test from 'node:test';
import { newCoverageDraft } from '../panel/coverage-defaults.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('fresh coverage defaults to Date range in the machine timezone', () => {
    const draft = newCoverageDraft(Date.parse('2027-01-01T07:00Z'), 'America/Los_Angeles', null);
    assert.equal(draft.date_range, true);
    assert.equal(draft.timezone, 'America/Los_Angeles');
    assert.equal(draft.starts_now, false);
});

test('expired coverage starts tomorrow in the previous timezone and preserves its span', () => {
    const previous = {
        date_range: true,
        mode: 'continuous' as const,
        timezone: 'Asia/Kolkata',
        starts_at: Date.parse('2026-12-03T04:00Z'),
        starts_on: '2026-12-03',
        starts_at_time: '09:30',
        ends_on: '2026-12-05',
        ends_at_time: '16:30',
    };
    assert.deepEqual(newCoverageDraft(Date.parse('2027-01-01T19:00Z'), 'UTC', previous), {
        date_range: true,
        mode: 'continuous',
        timezone: 'Asia/Kolkata',
        starts_on: '2027-01-03',
        starts_at_time: '09:30',
        ends_on: '2027-01-05',
        ends_at_time: '16:30',
        starts_now: false,
    });
});

test('coverage history retains an explicit Date range even for one calendar day', (t) => {
    const board = openTaskBoard(':memory:', { now: () => new Date('2027-01-01T08:00Z') });
    t.after(() => board.close());
    assert.equal(board.pendingCoverage(true).previous, null);
    const settings = {
        date_range: true,
        repeat: false,
        mode: 'continuous',
        timezone: 'Asia/Tokyo',
        starts_on: '2027-01-02',
        starts_at_time: '09:30',
        ends_on: '2027-01-02',
        ends_at_time: '16:30',
    };
    const id = '6bc6c3a1-4543-4c51-8d45-c1da74213f34';
    const launcher = {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: 'a'.repeat(64),
    };
    const {
        shifts: [shift],
    } = board.reserveCoverage(id, settings, launcher);
    const singleDay = { ...settings, date_range: false };
    assert.throws(() => board.reserveCoverage(id, singleDay, launcher), { status: 409 });
    assert.equal(board.pendingCoverage(true).previous, null);
    board.claimCoverageLauncher(shift.id);
    board.confirmCoverageLauncher(shift.id, { taskId: 'fixture', nextRunAt: shift.starts_at });
    assert.deepEqual(board.pendingCoverage(true).previous, {
        ...settings,
        starts_at: Date.parse('2027-01-02T00:30Z'),
    });
    const revision = board.reserveCoverageEdit(id, 1, singleDay);
    assert.equal(board.reserveCoverageEdit(id, 1, singleDay), revision);
    assert.throws(() => board.reserveCoverageEdit(id, 1, settings), { status: 409 });
    assert.equal(board.getCoverageEdit(id)?.date_range, false);
    assert.equal(board.publishCoverageEdit(id, revision), true);
    const previous = board.pendingCoverage(true).previous;
    assert.equal(previous?.date_range, false);
    assert.deepEqual(newCoverageDraft(Date.parse('2027-01-01T08:00Z'), 'UTC', previous), {
        ...singleDay,
        starts_now: false,
    });
});
