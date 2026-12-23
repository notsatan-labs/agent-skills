import type { CoverageDraft, CoverageReservation, CoverageSetup } from '../contracts.ts';
import { connectCoverageCalendar, moveCalendarDate } from './coverage-calendar.ts';
import { errorMessage, getElement, showError } from './dom.ts';

interface CoverageActions {
    readSetup: () => Promise<CoverageSetup>;
    readReservation: (id: string) => Promise<CoverageReservation | null>;
    reserve: (id: string, draft: CoverageDraft) => Promise<CoverageReservation>;
    arm: (id: string, occurrence: number) => Promise<CoverageReservation>;
    refreshCoverage: (showOnCall: boolean) => Promise<void>;
}

function today() {
    const date = new Date(Date.now());
    return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function canArm(window: CoverageReservation, shift: CoverageReservation['shifts'][number]) {
    return (
        shift.native_task_id === null &&
        (shift.attempted_at !== null || (window.can_schedule && shift.starts_at > Date.now()))
    );
}

function hasPendingShifts(window: CoverageReservation) {
    return window.shifts.some((shift) => canArm(window, shift));
}

export function connectCoverageForm(actions: CoverageActions) {
    const setup = getElement('set-coverage', HTMLButtonElement);
    const resume = getElement('resume-coverage', HTMLButtonElement);
    const dialog = getElement('coverage-dialog', HTMLDialogElement);
    const form = getElement('coverage-form', HTMLFormElement);
    const heading = getElement('coverage-form-heading', HTMLElement);
    const fields = getElement('coverage-inputs', HTMLFieldSetElement);
    const status = getElement('coverage-form-status', HTMLElement);
    const error = getElement('coverage-form-error', HTMLElement);
    const zone = getElement('coverage-form-zone', HTMLElement);
    const availability = getElement('coverage-form-availability', HTMLElement);
    const range = getElement('coverage-range', HTMLInputElement);
    const single = getElement('coverage-single', HTMLInputElement);
    const continuous = getElement('coverage-continuous', HTMLInputElement);
    const business = getElement('coverage-business', HTMLInputElement);
    const startNow = getElement('coverage-start-now', HTMLInputElement);
    const startDay = getElement('coverage-start-day', HTMLInputElement);
    const endDay = getElement('coverage-end-day', HTMLInputElement);
    const startTime = getElement('coverage-start-time', HTMLInputElement);
    const endTime = getElement('coverage-end-time', HTMLInputElement);
    const close = getElement('close-coverage', HTMLButtonElement);
    const save = getElement('save-coverage', HTMLButtonElement);
    let timezone = '';
    let launcher: HTMLButtonElement = setup;
    let reading = 0;
    let checkingVisibility = 0;
    let saving = false;
    let pending: CoverageReservation | null = null;
    let attempt: { id: string; draft: CoverageDraft } | undefined;
    let reservationUnconfirmed = false;
    let allowNewCoverage = false;
    let rangeStart: string | undefined;
    let explicitDates: { start: string; end: string } | undefined;

    const drawCalendar = connectCoverageCalendar((day) => {
        if (startNow.checked) endDay.value = day;
        else if (single.checked || rangeStart === undefined) {
            startDay.value = day;
            endDay.value = day;
            rangeStart = single.checked ? undefined : day;
        } else {
            [startDay.value, endDay.value] = [rangeStart, day].sort();
            rangeStart = undefined;
        }
        updateDates(day, true);
    });

    function updateDates(cursor?: string, focus = false) {
        const minimum = pending?.starts_on ?? today();
        if (startNow.checked) startDay.value = minimum;
        if (single.checked) endDay.value = startDay.value;
        startDay.min = minimum;
        endDay.min = startDay.value || minimum;
        startDay.disabled = startNow.checked;
        startTime.disabled = startNow.checked;
        endDay.disabled = single.checked;
        drawCalendar({
            startsOn: startDay.value,
            endsOn: endDay.value,
            minimumDate: minimum,
            cursor: startNow.checked && single.checked ? startDay.value : cursor,
            focus,
            disabled: startNow.checked && single.checked,
        });
    }

    function showWindow(window: CoverageReservation | null, draft?: CoverageDraft) {
        const now = new Date(Date.now());
        const start = moveCalendarDate(today(), 'day', now.getHours() < 9 ? 0 : 1);
        pending = window;
        heading.textContent = window ? 'Finish setting coverage' : 'Set your coverage';
        const values = window ?? draft;
        timezone = values?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
        zone.textContent = `Choose a window. Time zone: ${timezone}.`;
        availability.hidden = allowNewCoverage || Boolean(window) || reservationUnconfirmed;
        startDay.value = values?.starts_on ?? start;
        endDay.value = values?.ends_on ?? start;
        startTime.value = values?.starts_at_time ?? '09:00';
        endTime.value = values?.ends_at_time ?? '17:00';
        startNow.checked = draft?.starts_now ?? false;
        range.checked = startDay.value !== endDay.value;
        single.checked = !range.checked;
        continuous.checked = values?.mode === 'continuous';
        business.checked = !continuous.checked;
        rangeStart = undefined;
        explicitDates = undefined;
        fields.disabled = Boolean(window) || reservationUnconfirmed;
        save.textContent = window || reservationUnconfirmed ? 'Retry scheduling' : 'Save window';
        close.textContent = window || reservationUnconfirmed ? 'Close' : 'Cancel';
        updateDates(startDay.value);
    }

    function positionDialog() {
        const { bottom, right } = launcher.getBoundingClientRect();
        dialog.style.setProperty('--coverage-top', `${bottom + 9}px`);
        dialog.style.setProperty('--coverage-right', `${window.innerWidth - right}px`);
    }

    function describeProgress(window: CoverageReservation) {
        const confirmed = window.shifts.filter(({ native_task_id }) => native_task_id !== null);
        status.textContent = `${confirmed.length} of ${window.shifts.length} shifts scheduled`;
        status.hidden = false;
        return confirmed.length === window.shifts.length;
    }

    async function open(trigger: HTMLButtonElement) {
        if (dialog.open) return;
        const requested = ++reading;
        launcher = trigger;
        showError(error);
        status.hidden = true;
        availability.hidden = true;
        positionDialog();
        dialog.showModal();
        fields.disabled = true;
        save.disabled = true;
        try {
            const setup =
                reservationUnconfirmed && attempt
                    ? {
                          window: await actions.readReservation(attempt.id),
                          can_schedule: allowNewCoverage,
                      }
                    : await actions.readSetup();
            if (!dialog.open || requested !== reading) return;
            const { window, can_schedule } = setup;
            allowNewCoverage = can_schedule;
            const draft = reservationUnconfirmed ? attempt?.draft : undefined;
            reservationUnconfirmed = false;
            showWindow(window, window ? undefined : draft);
            save.disabled = window ? !hasPendingShifts(window) : !allowNewCoverage;
            if (window) describeProgress(window);
            (window ? (save.disabled ? close : save) : single).focus();
        } catch (failure) {
            if (!dialog.open || requested !== reading) return;
            if (reservationUnconfirmed && attempt) {
                showWindow(null, attempt.draft);
                save.disabled = false;
            }
            showError(error, errorMessage(failure, 'Could not check for saved coverage.'));
            (save.disabled ? close : save).focus();
        }
    }

    async function reserveDraft() {
        const draft: CoverageDraft = (reservationUnconfirmed ? attempt?.draft : undefined) ?? {
            mode: continuous.checked ? 'continuous' : 'business_hours',
            timezone,
            starts_on: startDay.value,
            ends_on: endDay.value,
            starts_at_time: startTime.value,
            ends_at_time: endTime.value,
            starts_now: startNow.checked,
        };
        if (!attempt || JSON.stringify(draft) !== JSON.stringify(attempt.draft))
            attempt = { id: crypto.randomUUID(), draft };
        const { id } = attempt;
        try {
            const saved = await actions.reserve(id, draft);
            reservationUnconfirmed = false;
            return saved;
        } catch (failure) {
            reservationUnconfirmed = true;
            const saved = await actions.readReservation(id);
            reservationUnconfirmed = false;
            if (saved) return saved;
            throw failure;
        }
    }

    async function saveCoverage() {
        if (saving || save.disabled || !form.reportValidity()) return;
        saving = true;
        close.disabled = true;
        save.disabled = true;
        fields.disabled = true;
        showError(error);
        try {
            if (!pending) showWindow(await reserveDraft());
            const reservation = pending;
            if (!reservation) return;
            describeProgress(reservation);
            let firstFailure: string | undefined;
            for (const shift of reservation.shifts.filter((entry) => canArm(reservation, entry))) {
                try {
                    pending = await actions.arm(reservation.id, shift.occurrence);
                    describeProgress(pending);
                } catch (failure) {
                    firstFailure ??= errorMessage(failure, 'Could not confirm a scheduled shift.');
                }
            }
            const current = await actions.readReservation(reservation.id).catch(() => pending);
            if (current) pending = current;
            if (pending && describeProgress(pending)) {
                attempt = undefined;
                dialog.close();
                await actions.refreshCoverage(true);
            } else {
                showError(error, firstFailure ?? 'Some shifts could not be scheduled.');
                await actions.refreshCoverage(false);
            }
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not save the coverage window.'));
        } finally {
            saving = false;
            close.disabled = false;
            fields.disabled = Boolean(pending) || reservationUnconfirmed;
            if (reservationUnconfirmed) {
                save.textContent = 'Retry scheduling';
                close.textContent = 'Close';
            }
            save.disabled = pending ? !hasPendingShifts(pending) : !allowNewCoverage;
            if (dialog.open && !error.hidden) (save.disabled ? close : save).focus();
        }
    }

    save.addEventListener('click', () => void saveCoverage());
    form.addEventListener('submit', (event) => event.preventDefault());
    for (const input of [single, range, startDay, endDay]) {
        input.addEventListener('change', () => {
            rangeStart = undefined;
            updateDates(input === endDay ? endDay.value : startDay.value);
        });
    }
    startNow.addEventListener('change', () => {
        if (startNow.checked) explicitDates = { start: startDay.value, end: endDay.value };
        else if (explicitDates) {
            startDay.value = explicitDates.start;
            endDay.value = explicitDates.end;
            explicitDates = undefined;
        }
        rangeStart = undefined;
        updateDates(startDay.value);
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target !== dialog || saving) return;
        const { left, right, top, bottom } = dialog.getBoundingClientRect();
        if (
            event.clientX < left ||
            event.clientX > right ||
            event.clientY < top ||
            event.clientY > bottom
        )
            dialog.close();
    });
    dialog.addEventListener('cancel', (event) => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        if (!launcher.closest('[hidden]')) launcher.focus();
        else if (!resume.closest('[hidden]')) resume.focus();
        else getElement('task-heading', HTMLElement).focus();
    });
    window.addEventListener('resize', () => {
        if (dialog.open) positionDialog();
    });
    setup.addEventListener('click', () => void open(setup));
    resume.addEventListener('click', () => void open(resume));

    return async function showCoverageControl(covered: boolean) {
        const requested = ++checkingVisibility;
        setup.hidden = covered;
        if (!covered) {
            resume.hidden = true;
            return;
        }
        const setupState = await actions.readSetup().catch(() => null);
        if (requested === checkingVisibility) resume.hidden = !setupState?.window;
    };
}
