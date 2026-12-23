import type {
    CoverageDisplayWindow,
    CoverageReservation,
    CoverageWindowSummary,
} from '../contracts.ts';
import { coverageHours } from './coverage-clock.ts';
import { errorMessage, getElement, showError } from './dom.ts';

interface CoverageSettingsActions {
    read: (id: string) => Promise<CoverageReservation | null>;
    cancel: (id: string, revision: number) => Promise<CoverageReservation>;
    disable: (id: string, occurrence: number) => Promise<CoverageReservation>;
    refresh: () => Promise<void>;
}

function futureShifts(window: CoverageReservation, after: number) {
    return window.shifts.filter(
        ({ starts_at, disabled_at, missed_at }) =>
            starts_at > after && disabled_at === null && missed_at === null,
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
    const recovery = getElement('recover-cancellation', HTMLElement);
    const menu = getElement('coverage-settings-dialog', HTMLDialogElement);
    const menuHeading = getElement('coverage-settings-heading', HTMLElement);
    const summary = getElement('coverage-settings-summary', HTMLElement);
    const menuError = getElement('coverage-settings-error', HTMLElement);
    const showCancel = getElement('show-cancel-coverage', HTMLButtonElement);
    const cancelOption = getElement('coverage-cancel-option', HTMLElement);
    const cancelHint = getElement('coverage-cancel-hint', HTMLElement);
    const confirmation = getElement('coverage-cancel-dialog', HTMLDialogElement);
    const cancelHeading = getElement('coverage-cancel-heading', HTMLElement);
    const description = getElement('coverage-cancel-description', HTMLElement);
    const progress = getElement('coverage-cancel-progress', HTMLElement);
    const error = getElement('coverage-cancel-error', HTMLElement);
    const keep = getElement('keep-coverage', HTMLButtonElement);
    const confirm = getElement('confirm-cancel-coverage', HTMLButtonElement);
    const taskHeading = getElement('task-heading', HTMLElement);
    let visibleCoverage: CoverageDisplayWindow | null = null;
    let selected: CoverageReservation | null = null;
    let launcher = settingsButton;
    let openRequest = 0;
    let busy = false;

    function restoreFocus() {
        if (launcher.isConnected && !launcher.closest('[hidden]')) {
            launcher.focus();
            return;
        }
        const tab = document.querySelector<HTMLElement>('#coverage-tabs [aria-selected="true"]');
        (tab && !tab.closest('[hidden]') ? tab : taskHeading).focus();
    }

    function renderHeader(coverage: CoverageDisplayWindow, now: number) {
        const active = coverage.shifts.find(
            ({ starts_at, ends_at }) => starts_at <= now && now < ends_at,
        );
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
        const hours = coverageHours(coverage);
        summary.textContent = `${dateRange(coverage, false)} · ${hours} · ${coverage.timezone} · Repeat off`;
        return Boolean(active);
    }

    function positionMenu() {
        const { bottom, right } = launcher.getBoundingClientRect();
        menu.style.setProperty('--coverage-top', `${bottom + 8}px`);
        menu.style.setProperty('--coverage-right', `${innerWidth - right}px`);
    }

    async function openSettings(trigger: HTMLButtonElement, target: CoverageDisplayWindow) {
        if (menu.open || confirmation.open) return;
        const requested = ++openRequest;
        launcher = trigger;
        selected = null;
        cancelHint.textContent = '';
        cancelOption.textContent = 'Cancel this coverage window…';
        showError(menuError);
        renderHeader(target, Date.now());
        positionMenu();
        showCancel.disabled = true;
        launcher.setAttribute('aria-expanded', 'true');
        menu.showModal();
        try {
            const window = await actions.read(target.id);
            if (requested !== openRequest || !menu.open) return;
            selected = window;
            const now = Date.now();
            let activeShift = false;
            if (window) {
                const remaining = window.shifts.filter(
                    ({ disabled_at, missed_at, attempted_at }) =>
                        disabled_at === null && missed_at === null && attempted_at !== null,
                );
                activeShift = renderHeader({ ...window, shifts: remaining }, now);
            }
            if (window?.cancellation_requested_at != null && window.cancelled_at === null) {
                showCancel.disabled = false;
                cancelOption.textContent = 'Continue cancellation…';
                cancelHint.textContent = 'Check the remaining shifts for confirmation.';
            } else if (window?.can_schedule && !activeShift && futureShifts(window, now).length) {
                showCancel.disabled = false;
                cancelHint.textContent = 'Disable the remaining scheduled shifts.';
            } else {
                cancelHint.textContent = activeShift
                    ? 'The current shift must wind down first.'
                    : window
                      ? 'No future shifts can be cancelled here.'
                      : 'No saved schedule for this window.';
            }
            (showCancel.disabled ? menuHeading : showCancel).focus();
        } catch (failure) {
            if (requested === openRequest && menu.open)
                showError(menuError, errorMessage(failure, 'Could not read coverage settings.'));
        }
    }

    function showConfirmation() {
        if (!selected) return;
        const requestedAt = selected.cancellation_requested_at;
        cancelHeading.textContent = `Cancel coverage for ${dateRange(selected)}?`;
        if (requestedAt !== null)
            description.textContent = 'Check the status of the remaining shifts.';
        else {
            const count = futureShifts(selected, Date.now()).length;
            description.textContent =
                count === 1
                    ? 'The remaining shift in this window will be skipped.'
                    : `The remaining ${count} shifts in this window will be skipped.`;
        }
        progress.hidden = true;
        showError(error);
        keep.textContent = requestedAt === null ? 'Keep coverage' : 'Close';
        confirm.textContent = requestedAt === null ? 'Cancel coverage' : 'Check cancellation';
        menu.close();
        confirmation.showModal();
        keep.focus();
    }

    async function reserveCancellation(window: CoverageReservation) {
        try {
            return await actions.cancel(window.id, window.revision);
        } catch (failure) {
            const saved = await actions.read(window.id).catch(() => null);
            if (saved?.revision === window.revision && saved.cancellation_requested_at !== null)
                return saved;
            throw failure;
        }
    }

    async function confirmCancellation() {
        if (!selected || busy) return;
        busy = true;
        keep.disabled = true;
        confirm.disabled = true;
        showError(error);
        try {
            let current = await reserveCancellation(selected);
            selected = current;
            const requestedAt = current.cancellation_requested_at;
            if (requestedAt === null) throw new Error('The cancellation was not reserved.');
            keep.textContent = 'Close';
            confirm.textContent = 'Check cancellation';
            const outstanding = futureShifts(current, requestedAt).filter(
                ({ attempted_at }) => attempted_at !== null,
            );
            progress.hidden = false;
            let failure: string | undefined;
            for (const [index, shift] of outstanding.entries()) {
                progress.textContent = `Checking shift ${index + 1} of ${outstanding.length}…`;
                try {
                    current = await actions.disable(current.id, shift.occurrence);
                } catch (problem) {
                    failure ??= errorMessage(problem, 'Could not confirm the future shift.');
                }
            }
            const saved = await actions.read(current.id).catch(() => null);
            selected = saved?.revision === current.revision ? saved : current;
            if (selected.cancelled_at === null)
                showError(error, failure ?? 'Some future shifts are still unconfirmed.');
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not cancel coverage.'));
        } finally {
            await actions.refresh().catch(() => {});
            if (selected?.cancelled_at != null) confirmation.close();
            busy = false;
            keep.disabled = false;
            confirm.disabled = false;
            progress.hidden = true;
            if (confirmation.open) confirm.focus();
        }
    }

    settingsButton.addEventListener('click', () => {
        if (visibleCoverage) void openSettings(settingsButton, visibleCoverage);
    });
    showCancel.addEventListener('click', showConfirmation);
    keep.addEventListener('click', () => confirmation.close());
    confirm.addEventListener('click', () => void confirmCancellation());
    menu.addEventListener('close', () => {
        if (menu.open) return;
        launcher.setAttribute('aria-expanded', 'false');
        if (!confirmation.open) restoreFocus();
    });
    confirmation.addEventListener('close', () => {
        if (!confirmation.open) restoreFocus();
    });
    confirmation.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
    });
    window.addEventListener('resize', () => {
        if (menu.open) positionMenu();
    });
    menu.addEventListener('click', (event) => {
        if (event.target !== menu) return;
        const { left, right, top, bottom } = menu.getBoundingClientRect();
        if (
            event.clientX < left ||
            event.clientX > right ||
            event.clientY < top ||
            event.clientY > bottom
        )
            menu.close();
    });

    return {
        showWindow(coverage: CoverageDisplayWindow | null) {
            visibleCoverage = coverage;
            const focused = document.activeElement === settingsButton;
            settingsButton.hidden = !coverage;
            if (focused && settingsButton.hidden) taskHeading.focus();
        },
        showRecoveries(cancellations: CoverageWindowSummary[], currentId: string | undefined) {
            const pending = cancellations.filter(({ id }) => id !== currentId);
            const buttons = new Map(
                Array.from(
                    recovery.querySelectorAll<HTMLButtonElement>('button[data-window-id]'),
                    (button) => [button.dataset.windowId, button],
                ),
            );
            for (const window of pending) {
                if (buttons.delete(window.id)) continue;
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.windowId = window.id;
                button.textContent = `Check cancellation · ${dateRange(window)}`;
                button.setAttribute('aria-haspopup', 'dialog');
                button.setAttribute('aria-expanded', 'false');
                button.addEventListener(
                    'click',
                    () => void openSettings(button, { ...window, shifts: [] }),
                );
                recovery.append(button);
            }
            for (const button of buttons.values()) {
                if (document.activeElement === button) taskHeading.focus();
                button.remove();
            }
            recovery.hidden = pending.length === 0;
        },
    };
}
