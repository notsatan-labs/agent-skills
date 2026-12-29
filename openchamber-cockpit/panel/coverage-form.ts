import type { CoverageDraft, CoverageReservation, CoverageSetup } from '../contracts.ts';
import { connectCoverageCalendar } from './coverage-calendar.ts';
import { coverageDay, newCoverageDraft } from './coverage-defaults.ts';
import { errorMessage, getElement, positionCoverageDialog, showError } from './dom.ts';

const DAY = 86_400_000;
const MAX_DAYS = 14;

interface CoverageActions {
    readSetup: () => Promise<CoverageSetup>;
    readReservation: (id: string) => Promise<CoverageReservation | null>;
    create: (draft: CoverageDraft) => Promise<CoverageReservation>;
    edit: (id: string, revision: number, draft: CoverageDraft) => Promise<CoverageReservation>;
    refreshCoverage: (showOnCall: boolean) => Promise<void>;
}

function editableDates(saved: CoverageReservation): CoverageDraft {
    const now = Date.now();
    if (saved.starts_at > now) return { ...saved, starts_now: false };
    const next = saved.shifts.find(
        ({ disabled_at, starts_at }) => disabled_at === null && starts_at > now,
    );
    const start =
        next?.starts_at ?? Math.max(saved.ends_at, Math.ceil((now + 60_000) / 60_000) * 60_000);
    const end = start < saved.ends_at ? saved.ends_at : start + 60 * 60_000;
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
        date_range: saved.date_range || starts_on !== ends_on,
        starts_on,
        starts_at_time,
        ends_on,
        ends_at_time,
        starts_now: false,
    };
}

export function connectCoverageForm(actions: CoverageActions) {
    const setup = getElement('set-coverage', HTMLButtonElement);
    const dialog = getElement('coverage-dialog', HTMLDialogElement);
    const form = getElement('coverage-form', HTMLFormElement);
    const heading = getElement('coverage-form-heading', HTMLElement);
    const fields = getElement('coverage-inputs', HTMLFieldSetElement);
    const error = getElement('coverage-form-error', HTMLElement);
    const hint = getElement('coverage-form-hint', HTMLElement);
    const timezone = getElement('coverage-timezone', HTMLSelectElement);
    const range = getElement('coverage-range', HTMLInputElement);
    const single = getElement('coverage-single', HTMLInputElement);
    const continuous = getElement('coverage-continuous', HTMLInputElement);
    const business = getElement('coverage-business', HTMLInputElement);
    const startNow = getElement('coverage-start-now', HTMLButtonElement);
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
    let rangeStart: string | undefined;
    let explicitDates: { start: string; end: string } | undefined;
    let editing: { id: string; revision: number } | null = null;

    const startsNow = () => startNow.getAttribute('aria-pressed') === 'true';
    function setStartNow(enabled: boolean) {
        startNow.setAttribute('aria-pressed', String(enabled));
        startNow.textContent = enabled ? 'On' : 'Off';
    }

    const drawCalendar = connectCoverageCalendar((day) => {
        if (startsNow()) endDay.value = day;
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
        const minimum = coverageDay(Date.now(), timezone.value);
        const immediate = startsNow();
        if (immediate) startDay.value = minimum;
        if (single.checked) endDay.value = startDay.value;
        startDay.min = minimum;
        endDay.min = startDay.value || minimum;
        startDay.disabled = immediate;
        startTime.disabled = immediate;
        endDay.disabled = single.checked;
        if (startDay.value && endDay.value) {
            const spanDays = (Date.parse(endDay.value) - Date.parse(startDay.value)) / DAY + 1;
            endDay.setCustomValidity(
                spanDays > MAX_DAYS ? `Coverage windows can span at most ${MAX_DAYS} days.` : '',
            );
        } else {
            endDay.setCustomValidity('');
        }
        drawCalendar({
            startsOn: startDay.value,
            endsOn: endDay.value,
            minimumDate: minimum,
            cursor: immediate && single.checked ? startDay.value : cursor,
            focus,
            disabled: immediate && single.checked,
        });
    }

    function populate(draft: CoverageDraft) {
        heading.textContent = editing ? 'Edit coverage' : 'Add On-Call';
        save.textContent = editing ? 'Save changes' : 'Save Schedule';
        if (!zones.has(draft.timezone)) {
            zones.add(draft.timezone);
            timezone.add(new Option(draft.timezone.replaceAll('_', ' '), draft.timezone));
        }
        timezone.value = draft.timezone;
        hint.hidden = !editing;
        startDay.value = draft.starts_on;
        endDay.value = draft.ends_on;
        startTime.value = draft.starts_at_time;
        endTime.value = draft.ends_at_time;
        setStartNow(draft.starts_now);
        startNowOption.hidden = Boolean(editing);
        (draft.date_range ? range : single).checked = true;
        (draft.mode === 'continuous' ? continuous : business).checked = true;
        rangeStart = undefined;
        explicitDates = undefined;
        updateDates(startDay.value);
    }

    const positionDialog = () => positionCoverageDialog(dialog, launcher, 9);

    async function open(trigger: HTMLButtonElement, editId?: string) {
        if (dialog.open) return;
        const requested = ++reading;
        launcher = trigger;
        editing = null;
        showError(error);
        positionDialog();
        dialog.showModal();
        launcher.setAttribute('aria-expanded', 'true');
        fields.disabled = true;
        save.disabled = true;
        try {
            if (editId) {
                const saved = await actions.readReservation(editId);
                if (!dialog.open || requested !== reading) return;
                if (!saved) throw new Error('Coverage window not found.');
                editing = { id: saved.id, revision: saved.revision };
                populate(editableDates(saved));
            } else {
                const { previous } = await actions.readSetup();
                if (!dialog.open || requested !== reading) return;
                populate(newCoverageDraft(Date.now(), machineZone(), previous));
            }
            fields.disabled = false;
            save.disabled = false;
            (editing ? save : range.checked ? range : single).focus();
        } catch (failure) {
            if (!dialog.open || requested !== reading) return;
            showError(error, errorMessage(failure, 'Could not load coverage settings.'));
            close.focus();
        }
    }

    function readDraft(): CoverageDraft {
        return {
            mode: continuous.checked ? 'continuous' : 'business_hours',
            timezone: timezone.value,
            date_range: range.checked,
            starts_on: startDay.value,
            ends_on: endDay.value,
            starts_at_time: startTime.value,
            ends_at_time: endTime.value,
            starts_now: startsNow(),
        };
    }

    async function saveCoverage() {
        if (saving || save.disabled || !form.reportValidity()) return;
        saving = true;
        close.disabled = true;
        save.disabled = true;
        fields.disabled = true;
        showError(error);
        try {
            const draft = readDraft();
            if (editing) {
                await actions.edit(editing.id, editing.revision, draft);
                dialog.close();
                await actions.refreshCoverage(false);
            } else {
                await actions.create(draft);
                dialog.close();
                await actions.refreshCoverage(true);
            }
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not save the coverage window.'));
        } finally {
            saving = false;
            close.disabled = false;
            fields.disabled = false;
            save.disabled = false;
            if (dialog.open && !error.hidden) save.focus();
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
    startNow.addEventListener('click', () => {
        const immediate = !startsNow();
        setStartNow(immediate);
        if (immediate) explicitDates = { start: startDay.value, end: endDay.value };
        else if (explicitDates) {
            startDay.value = explicitDates.start;
            endDay.value = explicitDates.end;
            explicitDates = undefined;
        }
        rangeStart = undefined;
        updateDates(startDay.value);
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        launcher.setAttribute('aria-expanded', 'false');
        if (launcher.isConnected && !launcher.closest('[hidden]')) launcher.focus();
        else getElement('task-heading', HTMLElement).focus();
    });
    window.addEventListener('resize', () => {
        if (dialog.open) positionDialog();
    });
    setup.addEventListener('click', () => void open(setup));

    return {
        showCoverageControl(covered: boolean) {
            setup.hidden = covered;
        },
        openCoverageEdit: (trigger: HTMLButtonElement, id: string) => open(trigger, id),
    };
}
