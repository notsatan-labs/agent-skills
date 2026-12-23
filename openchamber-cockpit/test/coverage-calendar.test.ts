import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDays, moveCalendarDate } from '../panel/coverage-calendar.ts';

test('coverage calendar starts on Monday and includes the full range across a year boundary', () => {
    const days = calendarDays('2026-12-28');
    assert.equal(days.length, 42);
    assert.equal(days[0], '2026-11-30');
    assert.deepEqual(days.slice(28, 36), [
        '2026-12-28',
        '2026-12-29',
        '2026-12-30',
        '2026-12-31',
        '2027-01-01',
        '2027-01-02',
        '2027-01-03',
        '2027-01-04',
    ]);
    assert.equal(days.at(-1), '2027-01-10');
});

test('calendar month navigation clamps the focused day inside the destination month', () => {
    assert.equal(moveCalendarDate('2028-01-31', 'month', 1), '2028-02-29');
    assert.equal(moveCalendarDate('2027-03-31', 'month', -1), '2027-02-28');
    assert.equal(moveCalendarDate('2027-03-14', 'day', 1), '2027-03-15');
    assert.equal(moveCalendarDate('2026-12-28', 'day', 7), '2027-01-04');
});
