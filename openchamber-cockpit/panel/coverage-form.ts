import type {
    CoverageDraft,
    CoverageEditState,
    CoverageReservation,
    CoverageSetup,
} from '../contracts.ts';
import { connectCoverageCalendar } from './coverage-calendar.ts';
import { coverageDay, newCoverageDraft } from './coverage-defaults.ts';
import { errorMessage, getElement, showError } from './dom.ts';

interface CoverageActions {
    readSetup: () => Promise<CoverageSetup>;
    readReservation: (id: string) => Promise<CoverageReservation | null>;
    reserve: (id: string, draft: CoverageDraft) => Promise<CoverageReservation>;
    arm: (id: string, occurrence: number) => Promise<CoverageReservation>;
    readEdit: (id: string) => Promise<CoverageEditState>;
    reserveEdit: (id: string, revision: number, draft: CoverageDraft) => Promise<CoverageEditState>;
    applyEdit: (id: string, revision: number, action: number) => Promise<CoverageEditState>;
    finalizeEdit: (id: string, revision: number) => Promise<CoverageEditState>;
    discardEdit: (id: string, revision: number) => Promise<CoverageEditState>;
    refreshCoverage: (showOnCall: boolean) => Promise<void>;
}

interface EditSession {
    id: string;
    state: CoverageEditState | null;
    reservation: { revision: number; draft: CoverageDraft } | null;
    verifyActions: boolean;
    finished: boolean;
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

function editableDates(saved: CoverageReservation): CoverageDraft {
    const now = Date.now();
    if (saved.repeat || saved.starts_at > now) return { ...saved, starts_now: false };
    const savedEnd = saved.effective_ends_at ?? saved.ends_at;
    const next = saved.shifts.find(({ starts_at }) => starts_at > now);
    const start =
        next?.starts_at ?? Math.max(savedEnd, Math.ceil((now + 60_000) / 60_000) * 60_000);
    const end = start < savedEnd ? savedEnd : start + 60 * 60_000;
    const clock = new Intl.DateTimeFormat('en-CA', {
        timeZone: saved.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    });
    function fields(instant: number) {
        const parts = Object.fromEntries(
            clock.formatToParts(instant).map(({ type, value }) => [type, value]),
        );
        return [`${parts.year}-${parts.month}-${parts.day}`, `${parts.hour}:${parts.minute}`];
    }
    const [starts_on, starts_at_time] = fields(start);
    const [ends_on, ends_at_time] = fields(end);
    return {
        mode: saved.mode,
        timezone: saved.timezone,
        date_range: saved.date_range,
        starts_on,
        starts_at_time,
        ends_on,
        ends_at_time,
        starts_now: false,
    };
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
    const hint = getElement('coverage-form-hint', HTMLElement);
    const timezone = getElement('coverage-timezone', HTMLSelectElement);
    const availability = getElement('coverage-form-availability', HTMLElement);
    const range = getElement('coverage-range', HTMLInputElement);
    const single = getElement('coverage-single', HTMLInputElement);
    const continuous = getElement('coverage-continuous', HTMLInputElement);
    const business = getElement('coverage-business', HTMLInputElement);
    const startNow = getElement('coverage-start-now', HTMLButtonElement);
    const repeat = getElement('coverage-repeat', HTMLButtonElement);
    const startNowOption = getElement('coverage-start-now-option', HTMLElement);
    const startDay = getElement('coverage-start-day', HTMLInputElement);
    const endDay = getElement('coverage-end-day', HTMLInputElement);
    const startTime = getElement('coverage-start-time', HTMLInputElement);
    const endTime = getElement('coverage-end-time', HTMLInputElement);
    const close = getElement('close-coverage', HTMLButtonElement);
    const save = getElement('save-coverage', HTMLButtonElement);
    const machineZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
    for (const zone of [...zones].sort()) {
        timezone.add(new Option(zone.replaceAll('_', ' '), zone));
    }
    let launcher: HTMLButtonElement = setup;
    let reading = 0;
    let saving = false;
    let pending: CoverageReservation | null = null;
    let attempt: { id: string; draft: CoverageDraft } | undefined;
    let reservationUnconfirmed = false;
    let allowNewCoverage = false;
    let rangeStart: string | undefined;
    let explicitDates: { start: string; end: string } | undefined;
    let editing: EditSession | null = null;

    const isOn = (button: HTMLButtonElement) => button.getAttribute('aria-pressed') === 'true';
    function setSwitch(button: HTMLButtonElement, enabled: boolean) {
        button.setAttribute('aria-pressed', String(enabled));
        button.textContent = enabled ? 'On' : 'Off';
    }

    const drawCalendar = connectCoverageCalendar((day) => {
        if (isOn(startNow)) endDay.value = day;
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
        timezone.title = timezone.selectedOptions[0]?.text ?? '';
        const today = coverageDay(Date.now(), timezone.value);
        const saved = editing?.state?.window;
        const minimum =
            pending?.starts_on ??
            (saved?.repeat && saved.starts_on < today ? saved.starts_on : today);
        const immediate = isOn(startNow);
        if (immediate) startDay.value = minimum;
        if (single.checked) endDay.value = startDay.value;
        startDay.min = minimum;
        endDay.min = startDay.value || minimum;
        startDay.disabled = immediate;
        startTime.disabled = immediate;
        endDay.disabled = single.checked;
        drawCalendar({
            startsOn: startDay.value,
            endsOn: endDay.value,
            minimumDate: minimum,
            cursor: immediate && single.checked ? startDay.value : cursor,
            focus,
            disabled: immediate && single.checked,
        });
    }

    function canDiscardEdit() {
        return (
            !editing?.verifyActions &&
            !editing?.reservation &&
            editing?.state?.edit?.actions.every(
                ({ attempted_at, confirmed_at, skipped_at }) =>
                    attempted_at === null && (confirmed_at === null || skipped_at !== null),
            )
        );
    }

    function syncDraftControls() {
        const locked = editing
            ? Boolean(
                  editing.state?.edit ||
                      editing.reservation ||
                      editing.verifyActions ||
                      editing.finished,
              )
            : Boolean(pending) || reservationUnconfirmed;
        fields.disabled = locked;
        save.textContent = editing
            ? locked
                ? 'Check edit'
                : 'Save changes'
            : locked
              ? 'Retry scheduling'
              : 'Save Schedule';
        close.textContent = locked ? 'Close' : 'Cancel';
        if (canDiscardEdit()) close.textContent = 'Discard edit';
        save.hidden = Boolean(editing?.finished);
    }

    function showWindow(window: CoverageReservation | null, draft?: CoverageDraft) {
        pending = window;
        heading.textContent = editing
            ? 'Edit coverage'
            : window
              ? 'Finish setting coverage'
              : 'Add On-Call';
        const values = window ?? draft ?? newCoverageDraft(Date.now(), machineZone(), null);
        if (!zones.has(values.timezone)) {
            zones.add(values.timezone);
            timezone.add(new Option(values.timezone.replaceAll('_', ' '), values.timezone));
        }
        timezone.value = values.timezone;
        hint.hidden = !editing;
        availability.hidden = allowNewCoverage || Boolean(window) || reservationUnconfirmed;
        startDay.value = values.starts_on;
        endDay.value = values.ends_on;
        startTime.value = values.starts_at_time;
        endTime.value = values.ends_at_time;
        setSwitch(startNow, draft?.starts_now ?? false);
        setSwitch(repeat, values.repeat === true);
        startNowOption.hidden = Boolean(editing);
        range.checked = values.date_range === true || startDay.value !== endDay.value;
        single.checked = !range.checked;
        continuous.checked = values.mode === 'continuous';
        business.checked = !continuous.checked;
        rangeStart = undefined;
        explicitDates = undefined;
        syncDraftControls();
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

    async function open(trigger: HTMLButtonElement, editId?: string) {
        if (dialog.open) return;
        const requested = ++reading;
        launcher = trigger;
        const edit: EditSession | null = editId
            ? { id: editId, state: null, reservation: null, verifyActions: false, finished: false }
            : null;
        editing = edit;
        showError(error);
        status.hidden = true;
        availability.hidden = true;
        positionDialog();
        dialog.showModal();
        launcher.setAttribute('aria-expanded', 'true');
        fields.disabled = true;
        save.disabled = true;
        try {
            if (edit) {
                const state = await actions.readEdit(edit.id);
                if (!dialog.open || requested !== reading) return;
                edit.state = state;
                allowNewCoverage = state.window.can_schedule;
                const values = state.edit
                    ? { ...state.edit, starts_now: false }
                    : editableDates(state.window);
                showWindow(null, values);
                if (state.edit) describeEditProgress(state);
                save.disabled = !state.edit && !allowNewCoverage;
                (save.disabled ? close : save).focus();
                return;
            }
            const setup =
                reservationUnconfirmed && attempt
                    ? {
                          window: await actions.readReservation(attempt.id),
                          previous: null,
                          can_schedule: allowNewCoverage,
                      }
                    : await actions.readSetup();
            if (!dialog.open || requested !== reading) return;
            const { window, previous, can_schedule } = setup;
            allowNewCoverage = can_schedule;
            const draft = reservationUnconfirmed ? attempt?.draft : undefined;
            reservationUnconfirmed = false;
            showWindow(
                window,
                window
                    ? undefined
                    : (draft ?? newCoverageDraft(Date.now(), machineZone(), previous ?? null)),
            );
            save.disabled = window ? !hasPendingShifts(window) : !allowNewCoverage;
            if (window) describeProgress(window);
            (window ? (save.disabled ? close : save) : range.checked ? range : single).focus();
        } catch (failure) {
            if (!dialog.open || requested !== reading) return;
            if (!edit && reservationUnconfirmed && attempt) {
                showWindow(null, attempt.draft);
                save.disabled = false;
            }
            showError(error, errorMessage(failure, 'Could not check for saved coverage.'));
            (save.disabled ? close : save).focus();
        }
    }

    function readDraft(): CoverageDraft {
        return {
            mode: continuous.checked ? 'continuous' : 'business_hours',
            timezone: timezone.value,
            date_range: range.checked,
            repeat: isOn(repeat),
            starts_on: startDay.value,
            ends_on: endDay.value,
            starts_at_time: startTime.value,
            ends_at_time: endTime.value,
            starts_now: isOn(startNow),
        };
    }

    async function reserveDraft() {
        const draft = (reservationUnconfirmed ? attempt?.draft : undefined) ?? readDraft();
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

    function describeEditProgress(state: CoverageEditState) {
        const actions = state.edit?.actions ?? [];
        status.textContent = `${actions.filter(({ confirmed_at }) => confirmed_at !== null).length} of ${actions.length} edit actions resolved`;
        status.hidden = false;
    }

    function hadSkippedChanges(state: CoverageEditState) {
        return state.edit
            ? state.edit.actions.some(({ skipped_at }) => skipped_at !== null)
            : state.skipped === true;
    }

    function reopenSavedEdit(edit: EditSession, state: CoverageEditState) {
        edit.state = state;
        allowNewCoverage = state.window.can_schedule;
        status.hidden = true;
        showWindow(
            null,
            state.edit ? { ...state.edit, starts_now: false } : editableDates(state.window),
        );
        if (state.edit) describeEditProgress(state);
    }

    async function checkEditReservation(edit: EditSession) {
        const submitted = edit.reservation;
        if (!submitted) throw new Error('No coverage edit is awaiting reservation.');
        const state = await actions.readEdit(edit.id);
        edit.reservation = null;
        const values = state.edit ?? state.window;
        const draft = submitted.draft;
        const sameDraft =
            values.mode === draft.mode &&
            values.timezone === draft.timezone &&
            Boolean(values.repeat) === Boolean(draft.repeat) &&
            values.date_range ===
                (draft.date_range === true || draft.starts_on !== draft.ends_on) &&
            values.starts_on === draft.starts_on &&
            values.starts_at_time === draft.starts_at_time &&
            values.ends_on === draft.ends_on &&
            values.ends_at_time === draft.ends_at_time;
        const sameRevision = state.edit
            ? state.window.revision === submitted.revision
            : state.window.revision > submitted.revision;
        if (sameDraft && sameRevision) return state;
        if (state.edit || state.window.revision !== submitted.revision) {
            reopenSavedEdit(edit, state);
            throw new Error('Coverage settings changed. Review the saved edit.');
        }
        edit.state = state;
        allowNewCoverage = state.window.can_schedule;
        throw new Error('The edit was not saved. Review the draft, then save it again.');
    }

    function readEditRevision(state: CoverageEditState, revision: number) {
        if (state.edit?.revision === revision) return state;
        if (state.window.revision === revision) return { ...state, edit: null };
    }

    async function saveEdit() {
        const edit = editing;
        if (!edit?.state) return;
        let state = edit.state;
        if (edit.reservation) {
            state = await checkEditReservation(edit);
        } else if (edit.verifyActions && state.edit) {
            const saved = await actions.readEdit(edit.id);
            edit.verifyActions = false;
            const matched = readEditRevision(saved, state.edit.revision);
            if (!matched) {
                reopenSavedEdit(edit, saved);
                throw new Error('Coverage settings changed. Review the saved edit.');
            }
            state = matched;
        } else if (!state.edit) {
            const revision = state.window.revision;
            const draft = readDraft();
            try {
                state = await actions.reserveEdit(edit.id, revision, draft);
            } catch {
                edit.reservation = { revision, draft };
                state = await checkEditReservation(edit);
            }
        }
        edit.state = state;
        const revision = state.edit?.revision;
        let failure: unknown;
        let skipped = hadSkippedChanges(state);
        if (state.edit && revision !== undefined) {
            for (const action of state.edit.actions.filter(
                ({ confirmed_at }) => confirmed_at === null,
            )) {
                try {
                    edit.verifyActions = true;
                    const reply = await actions.applyEdit(edit.id, revision, action.id);
                    const matched = readEditRevision(reply, revision);
                    if (!matched) throw new Error('Coverage settings changed. Reopen the editor.');
                    edit.state = matched;
                    edit.verifyActions = false;
                    skipped ||= hadSkippedChanges(matched);
                    if (matched.edit) describeEditProgress(matched);
                } catch (problem) {
                    failure ??= problem;
                }
            }
            const saved = await actions.readEdit(edit.id).catch(() => null);
            if (saved) {
                const matched = readEditRevision(saved, revision);
                edit.verifyActions = false;
                if (!matched) {
                    reopenSavedEdit(edit, saved);
                    throw new Error('Coverage settings changed. Review the saved edit.');
                }
                edit.state = matched;
                skipped ||= hadSkippedChanges(matched);
                if (matched.edit) describeEditProgress(matched);
            }
        }
        const unfinished = edit.state?.edit;
        if (
            !edit.verifyActions &&
            unfinished?.actions.every(({ confirmed_at }) => confirmed_at !== null)
        )
            edit.state = await actions.finalizeEdit(edit.id, unfinished.revision);
        skipped ||= Boolean(edit.state && hadSkippedChanges(edit.state));
        if (edit.state?.edit) {
            await actions.refreshCoverage(false);
            throw failure ?? new Error('Some edit actions still need confirmation.');
        }
        edit.finished = true;
        if (skipped) {
            status.textContent =
                'Coverage was updated. Expired changes that were never sent were skipped.';
            status.hidden = false;
        } else dialog.close();
        await actions.refreshCoverage(false);
    }

    async function saveCoverage() {
        if (saving || save.disabled || !form.reportValidity()) return;
        saving = true;
        close.disabled = true;
        save.disabled = true;
        fields.disabled = true;
        showError(error);
        try {
            if (editing) {
                await saveEdit();
                return;
            }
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
            syncDraftControls();
            save.disabled = editing
                ? editing.finished || (!editing.state?.edit && !allowNewCoverage)
                : pending
                  ? !hasPendingShifts(pending)
                  : !allowNewCoverage;
            if (dialog.open && (editing?.finished || !error.hidden))
                (save.disabled ? close : save).focus();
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
    timezone.addEventListener('change', () => {
        rangeStart = undefined;
        updateDates(startDay.value);
    });
    repeat.addEventListener('click', () => setSwitch(repeat, !isOn(repeat)));
    startNow.addEventListener('click', () => {
        const immediate = !isOn(startNow);
        setSwitch(startNow, immediate);
        if (immediate) explicitDates = { start: startDay.value, end: endDay.value };
        else if (explicitDates) {
            startDay.value = explicitDates.start;
            endDay.value = explicitDates.end;
            explicitDates = undefined;
        }
        rangeStart = undefined;
        updateDates(startDay.value);
    });
    close.addEventListener('click', async () => {
        const edit = editing;
        const revision = edit?.state?.edit?.revision;
        if (!edit || revision === undefined || !canDiscardEdit()) {
            dialog.close();
            return;
        }
        saving = true;
        close.disabled = true;
        save.disabled = true;
        try {
            edit.state = await actions.discardEdit(edit.id, revision);
            dialog.close();
            await actions.refreshCoverage(false);
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not discard the pending edit.'));
        } finally {
            saving = false;
            close.disabled = false;
            save.disabled = false;
        }
    });
    dialog.addEventListener('cancel', (event) => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        launcher.setAttribute('aria-expanded', 'false');
        if (launcher.isConnected && !launcher.closest('[hidden]')) launcher.focus();
        else if (!resume.closest('[hidden]')) resume.focus();
        else getElement('task-heading', HTMLElement).focus();
    });
    window.addEventListener('resize', () => {
        if (dialog.open) positionDialog();
    });
    setup.addEventListener('click', () => void open(setup));
    resume.addEventListener('click', () => void open(resume));

    return {
        showCoverageControl(covered: boolean, state: CoverageSetup | null) {
            setup.hidden = covered;
            resume.hidden = !covered || !state?.window;
        },
        openCoverageEdit: (trigger: HTMLButtonElement, id: string) => open(trigger, id),
    };
}
