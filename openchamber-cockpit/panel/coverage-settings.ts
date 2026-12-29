import type {
    CoverageDisplayWindow,
    CoverageReservation,
    CoverageWindowSummary,
} from '../contracts.ts';
import { activeCoverageShift, coverageHours } from './coverage-clock.ts';
import { errorMessage, getElement, positionCoverageDialog, showError } from './dom.ts';

interface CoverageSettingsActions {
    openEdit: (trigger: HTMLButtonElement, id: string) => Promise<void>;
    read: (id: string) => Promise<CoverageReservation | null>;
    endShift: (id: string, shiftId: number) => Promise<CoverageReservation>;
    cancel: (id: string, revision: number) => Promise<CoverageReservation>;
    refresh: () => Promise<void>;
}

function futureShifts(window: CoverageReservation, after: number) {
    return window.shifts.filter(
        ({ starts_at, disabled_at }) => starts_at > after && disabled_at === null,
    );
}

function dateRange(window: CoverageWindowSummary, showTimes = true) {
    const year = 366 * 86_400_000;
    const includeYear =
        window.ends_at - window.starts_at >= year || window.starts_at - Date.now() >= year;
    const format = new Intl.DateTimeFormat(undefined, {
        timeZone: window.timezone,
        month: 'short',
        day: 'numeric',
        ...(includeYear ? { year: 'numeric' } : {}),
    });
    const start = format.format(window.starts_at);
    const end = format.format(window.ends_at);
    if (start !== end) return `${start} – ${end}`;
    if (!showTimes) return start;
    const time = new Intl.DateTimeFormat(undefined, {
        timeZone: window.timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatRange(window.starts_at, window.ends_at);
    return `${start}, ${time}`;
}

export function connectCoverageSettings(actions: CoverageSettingsActions) {
    const settingsButton = getElement('coverage-settings', HTMLButtonElement);
    const menu = getElement('coverage-settings-dialog', HTMLDialogElement);
    const editDialog = getElement('coverage-dialog', HTMLDialogElement);
    const menuHeading = getElement('coverage-settings-heading', HTMLElement);
    const summary = getElement('coverage-settings-summary', HTMLElement);
    const menuError = getElement('coverage-settings-error', HTMLElement);
    const editCoverage = getElement('edit-coverage', HTMLButtonElement);
    const windDownRow = getElement('coverage-wind-down-row', HTMLElement);
    const endShift = getElement('end-coverage-shift', HTMLButtonElement);
    const windDownHint = getElement('coverage-wind-down-hint', HTMLElement);
    const showCancel = getElement('show-cancel-coverage', HTMLButtonElement);
    const cancelHint = getElement('coverage-cancel-hint', HTMLElement);
    const confirmation = getElement('coverage-cancel-dialog', HTMLDialogElement);
    const cancelHeading = getElement('coverage-cancel-heading', HTMLElement);
    const description = getElement('coverage-cancel-description', HTMLElement);
    const error = getElement('coverage-cancel-error', HTMLElement);
    const keep = getElement('keep-coverage', HTMLButtonElement);
    const confirm = getElement('confirm-cancel-coverage', HTMLButtonElement);
    const taskHeading = getElement('task-heading', HTMLElement);

    let visibleCoverage: CoverageDisplayWindow | null = null;
    let selected: CoverageReservation | null = null;
    let menuWindowId: string | undefined;
    let openRequest = 0;
    let busy = false;

    function restoreFocus() {
        if (settingsButton.isConnected && !settingsButton.closest('[hidden]')) {
            settingsButton.focus();
            return;
        }
        const tab = document.querySelector<HTMLElement>('#coverage-tabs [aria-selected="true"]');
        (tab && !tab.closest('[hidden]') ? tab : taskHeading).focus();
    }

    function renderHeader(coverage: CoverageDisplayWindow, now: number) {
        const active = activeCoverageShift(coverage, now);
        if (active && (active.mode ?? coverage.mode) === 'business_hours') {
            const cutoff = new Intl.DateTimeFormat(undefined, {
                timeZone: active.timezone ?? coverage.timezone,
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
            }).format(active.ends_at);
            menuHeading.textContent = `On call today until ${cutoff}`;
        } else {
            menuHeading.textContent = active ? 'Continuous coverage' : 'Coverage settings';
        }
        summary.textContent = `${dateRange(coverage, false)} · ${coverageHours(coverage)} · ${coverage.timezone}`;
    }

    function renderActions(window: CoverageReservation | null, target: CoverageDisplayWindow) {
        const now = Date.now();
        renderHeader(target, now);
        const active = window?.active_shift ?? null;
        const remaining = window ? futureShifts(window, now) : [];
        editCoverage.disabled =
            busy || !window || window.cancelled_at !== null || window.ends_at <= now;
        windDownRow.hidden = !active;
        endShift.disabled = busy || !active || active.ended_at !== null;
        if (active) {
            windDownHint.textContent = remaining.length
                ? 'Sends 5-min wind-down to Lead. Future days stay scheduled.'
                : 'Sends 5-min wind-down to Lead and ends this shift.';
        }
        const canCancel = Boolean(
            window && window.cancelled_at === null && (active || remaining.length),
        );
        showCancel.disabled = busy || !canCancel;
        cancelHint.textContent = active
            ? 'Sends 5-min wind-down to Lead and deletes remaining days.'
            : remaining.length
              ? 'Delete the remaining scheduled shifts.'
              : 'No shifts left to cancel.';
    }

    const positionMenu = () => positionCoverageDialog(menu, settingsButton, 8);

    async function openSettings(target: CoverageDisplayWindow) {
        if (menu.open || confirmation.open) return;
        const requested = ++openRequest;
        menuWindowId = target.id;
        selected = null;
        showError(menuError);
        windDownRow.hidden = true;
        renderHeader(target, Date.now());
        positionMenu();
        showCancel.disabled = true;
        editCoverage.disabled = true;
        settingsButton.setAttribute('aria-expanded', 'true');
        menu.showModal();
        try {
            const window = await actions.read(target.id);
            if (requested !== openRequest || !menu.open) return;
            if (visibleCoverage?.id !== target.id) {
                menu.close();
                return;
            }
            selected = window;
            renderActions(window, target);
            (editCoverage.disabled
                ? !endShift.disabled
                    ? endShift
                    : !showCancel.disabled
                      ? showCancel
                      : menuHeading
                : editCoverage
            ).focus();
        } catch (failure) {
            if (requested === openRequest && menu.open)
                showError(menuError, errorMessage(failure, 'Could not read coverage settings.'));
        }
    }

    function showConfirmation() {
        if (!selected || showCancel.disabled) return;
        const remaining = futureShifts(selected, Date.now()).length;
        const parts: string[] = [];
        if (selected.active_shift) {
            parts.push('The active Lead will receive a 5-minute wind-down request.');
        }
        if (remaining === 1) {
            parts.push('The remaining scheduled shift will be deleted from OpenChamber.');
        } else if (remaining > 1) {
            parts.push(
                `The remaining ${remaining} scheduled shifts will be deleted from OpenChamber.`,
            );
        }
        cancelHeading.textContent = `Cancel coverage for ${dateRange(selected)}?`;
        description.textContent = parts.join(' ');
        showError(error);
        menu.close();
        confirmation.showModal();
        keep.focus();
    }

    async function endCurrentShift() {
        const window = selected;
        const active = window?.active_shift;
        if (!window || !active || busy) return;
        busy = true;
        endShift.disabled = editCoverage.disabled = showCancel.disabled = true;
        showError(menuError);
        try {
            selected = await actions.endShift(window.id, active.shift_id);
            menu.close();
            await actions.refresh();
        } catch (failure) {
            showError(menuError, errorMessage(failure, 'Could not end the current shift.'));
        } finally {
            busy = false;
            if (menu.open && visibleCoverage?.id === window.id) {
                renderActions(selected, visibleCoverage);
            }
        }
    }

    async function confirmCancellation() {
        if (!selected || busy) return;
        busy = true;
        keep.disabled = true;
        confirm.disabled = true;
        showError(error);
        try {
            selected = await actions.cancel(selected.id, selected.revision);
            confirmation.close();
            await actions.refresh();
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not cancel coverage.'));
        } finally {
            busy = false;
            keep.disabled = false;
            confirm.disabled = false;
            if (confirmation.open) confirm.focus();
        }
    }

    settingsButton.addEventListener('click', () => {
        if (visibleCoverage) void openSettings(visibleCoverage);
    });
    editCoverage.addEventListener('click', () => {
        if (!selected || editCoverage.disabled) return;
        const id = selected.id;
        menu.close();
        void actions.openEdit(settingsButton, id);
    });
    showCancel.addEventListener('click', showConfirmation);
    endShift.addEventListener('click', () => void endCurrentShift());
    keep.addEventListener('click', () => confirmation.close());
    confirm.addEventListener('click', () => void confirmCancellation());
    menu.addEventListener('close', () => {
        if (menu.open || editDialog.open) return;
        settingsButton.setAttribute('aria-expanded', 'false');
        if (!confirmation.open) restoreFocus();
    });
    confirmation.addEventListener('close', () => {
        if (!confirmation.open) restoreFocus();
    });
    confirmation.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
    });
    menu.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
    });
    window.addEventListener('resize', () => {
        if (menu.open) positionMenu();
    });

    return {
        showWindow(coverage: CoverageDisplayWindow | null) {
            visibleCoverage = coverage;
            const focused = document.activeElement === settingsButton;
            settingsButton.hidden = !coverage;
            if (focused && settingsButton.hidden) taskHeading.focus();
            if (menu.open && !busy && menuWindowId !== coverage?.id) {
                menu.close();
            }
        },
    };
}
