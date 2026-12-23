import { getElement } from './dom.ts';

function dateAtNoon(day: string) {
    return new Date(`${day}T12:00:00Z`);
}

function dateKey(date: Date) {
    return date.toISOString().split('T')[0];
}

export function moveCalendarDate(day: string, unit: 'day' | 'month', amount: number) {
    const date = dateAtNoon(day);
    if (unit === 'day') date.setUTCDate(date.getUTCDate() + amount);
    else {
        const originalDay = date.getUTCDate();
        date.setUTCMonth(date.getUTCMonth() + amount, 1);
        const nextMonth = dateAtNoon(dateKey(date));
        nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 0);
        date.setUTCDate(Math.min(originalDay, nextMonth.getUTCDate()));
    }
    return dateKey(date);
}

export function calendarDays(day: string) {
    const first = dateAtNoon(day);
    first.setUTCDate(1);
    const daysSinceMonday = (first.getUTCDay() + 6) % 7;
    const firstDay = dateKey(first);
    return Array.from({ length: 42 }, (_, index) =>
        moveCalendarDate(firstDay, 'day', index - daysSinceMonday),
    );
}

const ARROW_DAYS: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
};
const LAST_DATE = '9999-12-31';

export function connectCoverageCalendar(pick: (day: string) => void) {
    const grid = getElement('coverage-days', HTMLElement);
    const month = getElement('coverage-month', HTMLElement);
    const previous = getElement('coverage-previous', HTMLButtonElement);
    const next = getElement('coverage-next', HTMLButtonElement);
    const monthLabel = new Intl.DateTimeFormat(undefined, {
        month: 'long',
        year: 'numeric',
        calendar: 'gregory',
        timeZone: 'UTC',
    });
    const dayLabel = new Intl.DateTimeFormat(undefined, {
        dateStyle: 'full',
        calendar: 'gregory',
        timeZone: 'UTC',
    });
    let activeDate = '';
    let monthDate = '';
    let start = '';
    let end = '';
    let minimum = '';
    let locked = false;

    function render(focus: boolean) {
        const monthName = monthLabel.format(dateAtNoon(monthDate));
        if (month.textContent !== monthName) month.textContent = monthName;
        previous.disabled = locked || monthDate.slice(0, 7) <= minimum.slice(0, 7);
        next.disabled = locked || monthDate.startsWith('9999-12');
        grid.replaceChildren(
            ...calendarDays(monthDate).map((day) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.day = day;
                button.textContent = String(dateAtNoon(day).getUTCDate());
                button.setAttribute('aria-label', dayLabel.format(dateAtNoon(day)));
                button.setAttribute('aria-pressed', String(day >= start && day <= end));
                button.classList.toggle('coverage-endpoint', day === start || day === end);
                button.classList.toggle('other-month', day.slice(0, 7) !== monthDate.slice(0, 7));
                button.disabled = locked || day < minimum || !/^\d{4}-/.test(day);
                button.tabIndex = day === activeDate ? 0 : -1;
                button.addEventListener('click', () => pick(day));
                return button;
            }),
        );
        if (focus) grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
    }

    function move(unit: 'day' | 'month', count: number, focus: boolean) {
        const day = moveCalendarDate(focus ? activeDate : monthDate, unit, count);
        if (!/^\d{4}-/.test(day)) return;
        activeDate = day < minimum ? minimum : day;
        if (unit === 'month' || !calendarDays(monthDate).includes(activeDate))
            monthDate = activeDate;
        render(focus);
    }

    grid.addEventListener('keydown', (event) => {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
            event.preventDefault();
            move('month', event.key === 'PageUp' ? -1 : 1, true);
        } else if (event.key in ARROW_DAYS) {
            event.preventDefault();
            move('day', ARROW_DAYS[event.key], true);
        }
    });
    previous.addEventListener('click', () => move('month', -1, false));
    next.addEventListener('click', () => move('month', 1, false));

    return ({
        startsOn,
        endsOn,
        minimumDate,
        cursor,
        focus = false,
        disabled = false,
    }: {
        startsOn: string;
        endsOn: string;
        minimumDate: string;
        cursor?: string;
        focus?: boolean;
        disabled?: boolean;
    }) => {
        minimum = minimumDate;
        start = startsOn;
        end = endsOn;
        locked = disabled;
        const day = cursor || activeDate || startsOn;
        activeDate = day < minimum || day > LAST_DATE ? minimum : day;
        if (!focus || !monthDate || !calendarDays(monthDate).includes(activeDate))
            monthDate = activeDate;
        render(focus);
    };
}
