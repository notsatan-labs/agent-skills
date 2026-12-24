import assert from 'node:assert/strict';
import test from 'node:test';
import { coverageShifts, planCoverage } from '../service/coverage-plan.ts';

test('daily coverage clips boundary days and follows the saved zone through DST', () => {
    const coverage = planCoverage(
        {
            mode: 'business_hours',
            date_range: true,
            starts_on: '2026-03-07',
            starts_at_time: '10:30',
            ends_on: '2026-03-09',
            ends_at_time: '15:00',
            timezone: 'America/New_York',
        },
        Date.parse('2026-03-01T12:00:00Z'),
    );
    assert.deepEqual(
        [...coverageShifts(coverage)].map(({ starts_at, ends_at }) => [
            new Date(starts_at).toISOString(),
            new Date(ends_at).toISOString(),
        ]),
        [
            ['2026-03-07T15:30:00.000Z', '2026-03-07T22:00:00.000Z'],
            ['2026-03-08T13:00:00.000Z', '2026-03-08T21:00:00.000Z'],
            ['2026-03-09T13:00:00.000Z', '2026-03-09T19:00:00.000Z'],
        ],
    );
});

test('continuous coverage is a single shift and Start now chooses a future native minute', () => {
    const coverage = planCoverage(
        {
            mode: 'continuous',
            date_range: true,
            starts_now: true,
            ends_on: '2026-11-02',
            ends_at_time: '08:00',
            timezone: 'America/New_York',
        },
        Date.parse('2026-11-01T04:30:29Z'),
    );
    const shifts = [...coverageShifts(coverage)];
    assert.equal(shifts.length, 1);
    assert.equal(new Date(shifts[0].starts_at).toISOString(), '2026-11-01T04:32:00.000Z');
    assert.equal(new Date(shifts[0].ends_at).toISOString(), '2026-11-02T13:00:00.000Z');
});
