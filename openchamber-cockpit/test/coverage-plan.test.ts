import assert from 'node:assert/strict';
import test from 'node:test';
import { newCoverageDraft } from '../panel/coverage-defaults.ts';
import { coverageShifts, planCoverage } from '../service/coverage-plan.ts';

test('daily coverage clips boundary days, follows DST, and enforces the 14-day cap', () => {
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
    assert.throws(
        () =>
            planCoverage(
                {
                    mode: 'continuous',
                    date_range: true,
                    starts_on: '2026-03-02',
                    starts_at_time: '09:00',
                    ends_on: '2026-03-16',
                    ends_at_time: '17:00',
                    timezone: 'UTC',
                },
                Date.parse('2026-03-01T12:00:00Z'),
            ),
        /at most 14 days/,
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

test('newCoverageDraft shifts expired windows to the same weekday pattern and handles morning hours', () => {
    // Previous window was Mon Dec 21 -> Fri Dec 25 (5 days); on Tue Dec 29, shifts to Mon Jan 4 -> Fri Jan 8
    const shifted = newCoverageDraft(Date.parse('2026-12-29T10:00Z'), 'UTC', {
        mode: 'business_hours',
        timezone: 'UTC',
        date_range: true,
        starts_on: '2026-12-21',
        ends_on: '2026-12-25',
        starts_at_time: '09:00',
        ends_at_time: '17:00',
        starts_at: Date.parse('2026-12-21T09:00Z'),
    });
    assert.equal(shifted.starts_on, '2027-01-04');
    assert.equal(shifted.ends_on, '2027-01-08');

    // First-time open at 08:00 local stays on today (regression check for '8' < '09')
    const morning = newCoverageDraft(Date.parse('2027-01-04T08:00Z'), 'UTC', null);
    assert.equal(morning.starts_on, '2027-01-04');
});
