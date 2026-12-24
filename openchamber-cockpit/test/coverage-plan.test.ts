import assert from 'node:assert/strict';
import test from 'node:test';
import { coverageShifts, planCoverage } from '../service/coverage-plan.ts';

test('daily coverage clips the boundary days and follows the saved zone through DST', () => {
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
    const now = Date.parse('2026-11-01T04:30:29Z');
    const coverage = planCoverage(
        {
            mode: 'continuous',
            date_range: true,
            starts_now: true,
            ends_on: '2026-11-02',
            ends_at_time: '08:00',
            timezone: 'America/New_York',
        },
        now,
    );
    const shifts = [...coverageShifts(coverage)];
    assert.equal(shifts.length, 1);
    const shift = shifts[0];
    assert.equal(new Date(shift.starts_at).toISOString(), '2026-11-01T04:32:00.000Z');
    assert.equal(new Date(shift.ends_at).toISOString(), '2026-11-02T13:00:00.000Z');
});

test('coverage rejects an ambiguous local boundary instead of silently moving it', () => {
    assert.throws(
        () =>
            planCoverage(
                {
                    mode: 'continuous',
                    date_range: true,
                    starts_on: '2026-11-01',
                    starts_at_time: '01:30',
                    ends_on: '2026-11-01',
                    ends_at_time: '08:00',
                    timezone: 'America/New_York',
                },
                Date.parse('2026-10-30T12:00:00Z'),
            ),
        /skipped or repeated/,
    );
});
