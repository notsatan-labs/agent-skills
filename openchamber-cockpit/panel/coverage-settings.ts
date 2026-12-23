import type {
    CoverageDisplayWindow,
    CoverageReservation,
    CoverageWindowSummary,
    WindDownReceipt,
} from '../contracts.ts';
import { activeCoverageShift, coverageHours } from './coverage-clock.ts';
import { errorMessage, getElement, showError } from './dom.ts';

interface CoverageSettingsActions {
    openEdit: (trigger: HTMLButtonElement, id: string) => Promise<void>;
    read: (id: string) => Promise<CoverageReservation | null>;
    endShift: (id: string, shift: number, revision: number) => Promise<WindDownReceipt>;
    readWindDown: (id: string, shift: number) => Promise<WindDownReceipt>;
    cancel: (id: string, revision: number, activeShift?: number) => Promise<CoverageReservation>;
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
    const editDialog = getElement('coverage-dialog', HTMLDialogElement);
    const menuHeading = getElement('coverage-settings-heading', HTMLElement);
    const summary = getElement('coverage-settings-summary', HTMLElement);
    const menuError = getElement('coverage-settings-error', HTMLElement);
    const editCoverage = getElement('edit-coverage', HTMLButtonElement);
    const editOption = getElement('coverage-edit-option', HTMLElement);
    const windDownRow = getElement('coverage-wind-down-row', HTMLElement);
    const endShift = getElement('end-coverage-shift', HTMLButtonElement);
    const windDownOption = getElement('coverage-wind-down-option', HTMLElement);
    const windDownHint = getElement('coverage-wind-down-hint', HTMLElement);
    const showCancel = getElement('show-cancel-coverage', HTMLButtonElement);
    const cancelOption = getElement('coverage-cancel-option', HTMLElement);
    const cancelHint = getElement('coverage-cancel-hint', HTMLElement);
    const confirmation = getElement('coverage-cancel-dialog', HTMLDialogElement);
    const cancelHeading = getElement('coverage-cancel-heading', HTMLElement);
    const description = getElement('coverage-cancel-description', HTMLElement);
    const effects = getElement('coverage-cancel-effects', HTMLElement);
    const progress = getElement('coverage-cancel-progress', HTMLElement);
    const error = getElement('coverage-cancel-error', HTMLElement);
    const keep = getElement('keep-coverage', HTMLButtonElement);
    const confirm = getElement('confirm-cancel-coverage', HTMLButtonElement);
    const taskHeading = getElement('task-heading', HTMLElement);
    let visibleCoverage: CoverageDisplayWindow | null = null;
    let selected: CoverageReservation | null = null;
    let pendingEdits = new Set<string>();
    let launcher = settingsButton;
    let menuWindowId: string | undefined;
    let openRequest = 0;
    let busy = false;
    let ending = false;

    function restoreFocus() {
        if (launcher.isConnected && !launcher.closest('[hidden]')) {
            launcher.focus();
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
        const hours = coverageHours(coverage);
        summary.textContent = `${dateRange(coverage, false)} · ${hours} · ${coverage.timezone} · Repeat off`;
        return Boolean(active);
    }

    function renderWindDown(window: CoverageReservation | null, active: boolean) {
        const state = window?.wind_down;
        windDownRow.hidden = !active && !state?.delivery;
        endShift.disabled = ending || !state?.can_request;
        windDownOption.textContent =
            state?.delivery === 'accepted' ? 'Wind-down requested' : 'End today’s shift now';
        if (ending) windDownHint.textContent = 'Sending the request to the Lead…';
        else if (state?.delivery === 'accepted')
            windDownHint.textContent =
                'Desktop accepted the request. Future shifts stay scheduled.';
        else if (state?.delivery === 'failed')
            windDownHint.textContent = 'Wind-down delivery failed.';
        else if (state?.delivery === 'unconfirmed')
            windDownHint.textContent = 'Wind-down delivery could not be confirmed.';
        else if (window && state?.can_request) {
            const now = Date.now();
            const date = new Intl.DateTimeFormat(undefined, {
                timeZone: window.timezone,
                weekday: 'short',
                month: 'short',
                day: 'numeric',
            });
            const time = new Intl.DateTimeFormat(undefined, {
                timeZone: window.timezone,
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
            });
            const next = futureShifts(window, now)[0];
            const weekday = new Intl.DateTimeFormat(undefined, {
                timeZone: window.timezone,
                weekday: 'long',
            });
            windDownHint.textContent = `End ${date.format(now)} at ${time.format(now)}.${next ? ` ${weekday.format(next.starts_at)} stays scheduled.` : ''}`;
        } else windDownHint.textContent = 'Available when Desktop can verify this shift’s Lead.';
    }

    function renderActions(window: CoverageReservation | null, target: CoverageDisplayWindow) {
        const now = Date.now();
        const hasEdit = pendingEdits.has(target.id);
        editOption.textContent = hasEdit ? 'Finish coverage edit…' : 'Edit coverage…';
        const effectiveEnd = window?.effective_ends_at ?? window?.ends_at;
        editCoverage.disabled =
            ending ||
            (!hasEdit &&
                (!window?.can_schedule || effectiveEnd === undefined || effectiveEnd <= now));
        let active = renderHeader(target, now);
        if (window) {
            const cutoff = window.wind_down;
            const confirmed = target.shifts.map((shift) =>
                cutoff?.delivery === 'accepted' &&
                cutoff.starts_at === shift.starts_at &&
                cutoff.requested_at !== null
                    ? {
                          ...shift,
                          ends_at: cutoff.requested_at,
                          planned_ends_at: shift.planned_ends_at ?? shift.ends_at,
                      }
                    : shift,
            );
            const displayed = new Map(confirmed.map((shift) => [shift.starts_at, shift]));
            const remaining: CoverageDisplayWindow['shifts'] = window.shifts
                .filter(
                    ({ disabled_at, missed_at, attempted_at }) =>
                        disabled_at === null && missed_at === null && attempted_at !== null,
                )
                .map((shift) => {
                    const current = displayed.get(shift.starts_at);
                    return {
                        ...shift,
                        ...current,
                        ends_at: Math.min(
                            shift.effective_ends_at ?? shift.ends_at,
                            current?.ends_at ?? shift.ends_at,
                        ),
                        planned_ends_at: shift.ends_at,
                    };
                });
            const retained = activeCoverageShift({ ...target, shifts: confirmed }, now);
            if (retained && !remaining.some(({ starts_at }) => starts_at === retained.starts_at))
                remaining.push(retained);
            active = renderHeader(
                { ...window, ends_at: effectiveEnd ?? window.ends_at, shifts: remaining },
                now,
            );
        }
        renderWindDown(window, active);
        showCancel.disabled = true;
        cancelOption.textContent = 'Cancel this coverage window…';
        if (ending) return;
        if (window?.cancellation_requested_at != null && window.cancelled_at === null) {
            showCancel.disabled = false;
            cancelOption.textContent = 'Continue cancellation…';
            cancelHint.textContent = window.waiting_for_wind_down
                ? 'Cancellation is saved. Waiting for wind-down or the scheduled cutoff.'
                : 'Check the remaining shifts for confirmation.';
        } else if (window?.can_schedule && !hasEdit && active && window.wind_down?.can_cancel) {
            showCancel.disabled = false;
            cancelHint.textContent = 'End today’s shift and remove the remaining days.';
        } else if (
            window?.can_schedule &&
            !hasEdit &&
            !active &&
            futureShifts(window, now).length
        ) {
            showCancel.disabled = false;
            cancelHint.textContent = 'Disable the remaining scheduled shifts.';
        } else {
            cancelHint.textContent = hasEdit
                ? 'Check the pending edit before cancelling coverage.'
                : active
                  ? 'The current shift must wind down first.'
                  : window
                    ? 'No future shifts can be cancelled here.'
                    : 'No saved schedule for this window.';
        }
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
        menuWindowId = target.id;
        selected = null;
        cancelHint.textContent = '';
        cancelOption.textContent = 'Cancel this coverage window…';
        showError(menuError);
        windDownRow.hidden = true;
        renderHeader(target, Date.now());
        positionMenu();
        showCancel.disabled = true;
        editCoverage.disabled = true;
        launcher.setAttribute('aria-expanded', 'true');
        menu.showModal();
        try {
            const window = await actions.read(target.id);
            if (requested !== openRequest || !menu.open) return;
            if (trigger === settingsButton && visibleCoverage?.id !== target.id) {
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
        const requestedAt = selected.cancellation_requested_at;
        const withWindDown = requestedAt === null && selected.wind_down?.can_request;
        effects.textContent = withWindDown
            ? 'Running checks may finish, and urgent findings may get a follow-up. Saved reports and chats are kept.'
            : requestedAt === null && selected.wind_down?.can_cancel
              ? 'The earlier wind-down result is kept. If delivery is unconfirmed or failed, cancellation waits for the scheduled cutoff.'
              : 'Saved reports and chats are kept.';
        cancelHeading.textContent = `Cancel coverage for ${dateRange(selected)}?`;
        if (requestedAt !== null)
            description.textContent = 'Check the status of the remaining shifts.';
        else {
            const count = futureShifts(selected, Date.now()).length;
            const windDown = withWindDown ? 'Today’s Lead will receive a wind-down request. ' : '';
            const future =
                count === 1
                    ? 'The remaining shift in this window will be skipped.'
                    : count > 1
                      ? `The remaining ${count} shifts in this window will be skipped.`
                      : '';
            description.textContent = `${windDown}${future}`.trim();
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
            return await actions.cancel(
                window.id,
                window.revision,
                window.wind_down?.can_cancel ? window.wind_down.shift_id : undefined,
            );
        } catch (failure) {
            const saved = await actions.read(window.id).catch(() => null);
            if (saved?.revision === window.revision && saved.cancellation_requested_at !== null)
                return saved;
            throw failure;
        }
    }

    async function requestWindDown(window: CoverageReservation, shift: number) {
        try {
            return await actions.endShift(window.id, shift, window.revision);
        } catch (failure) {
            const saved = await actions.readWindDown(window.id, shift).catch(() => null);
            if (saved?.shift_id === shift && saved.delivery) return saved;
            throw failure;
        }
    }

    async function endCurrentShift() {
        const window = selected;
        const control = window?.wind_down;
        if (!window || !control?.can_request || ending) return;
        ending = true;
        const requested = openRequest;
        endShift.disabled = editCoverage.disabled = showCancel.disabled = true;
        renderWindDown(window, true);
        showError(menuError);
        try {
            const receipt = await requestWindDown(window, control.shift_id);
            selected = {
                ...window,
                wind_down: {
                    ...control,
                    ...receipt,
                    active: receipt.delivery !== 'accepted',
                    can_request: false,
                },
            };
            await actions.refresh();
        } catch (failure) {
            if (requested === openRequest && menu.open)
                showError(menuError, errorMessage(failure, 'Could not request wind-down.'));
        } finally {
            ending = false;
            if (requested === openRequest && menu.open) {
                if (visibleCoverage?.id === window.id) {
                    renderActions(selected, visibleCoverage);
                    (endShift.disabled ? menuHeading : endShift).focus();
                } else {
                    menu.close();
                }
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
            if (selected.wind_down?.can_cancel) {
                progress.hidden = false;
                progress.textContent = 'Saving cancellation and requesting wind-down…';
            }
            let current = await reserveCancellation(selected);
            selected = current;
            if (current.waiting_for_wind_down)
                throw new Error(
                    current.wind_down?.delivery === 'failed'
                        ? 'Wind-down delivery failed. Cancellation is saved and waiting for the scheduled cutoff.'
                        : 'Wind-down is unconfirmed. Cancellation is saved and waiting for the scheduled cutoff.',
                );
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
    editCoverage.addEventListener('click', () => {
        if (!selected || editCoverage.disabled) return;
        const id = selected.id;
        menu.close();
        void actions.openEdit(launcher, id);
    });
    showCancel.addEventListener('click', showConfirmation);
    endShift.addEventListener('click', () => void endCurrentShift());
    keep.addEventListener('click', () => confirmation.close());
    confirm.addEventListener('click', () => void confirmCancellation());
    menu.addEventListener('close', () => {
        if (menu.open || editDialog.open) return;
        launcher.setAttribute('aria-expanded', 'false');
        if (!confirmation.open) restoreFocus();
    });
    confirmation.addEventListener('close', () => {
        if (!confirmation.open) restoreFocus();
    });
    confirmation.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
    });
    menu.addEventListener('cancel', (event) => {
        if (ending) event.preventDefault();
    });
    window.addEventListener('resize', () => {
        if (menu.open) positionMenu();
    });
    menu.addEventListener('click', (event) => {
        if (event.target !== menu || ending) return;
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
            if (
                menu.open &&
                !ending &&
                launcher === settingsButton &&
                menuWindowId !== coverage?.id
            ) {
                menu.close();
                return;
            }
            if (coverage && menu.open && !ending && selected?.id === coverage.id) {
                const requested = openRequest;
                void actions
                    .read(coverage.id)
                    .then((latest) => {
                        if (
                            requested !== openRequest ||
                            !menu.open ||
                            ending ||
                            visibleCoverage !== coverage
                        )
                            return;
                        selected = latest;
                        renderActions(latest, coverage);
                    })
                    .catch(() => {});
            }
        },
        showRecoveries(
            cancellations: CoverageWindowSummary[],
            edits: CoverageWindowSummary[],
            currentId: string | undefined,
        ) {
            pendingEdits = new Set(edits.map(({ id }) => id));
            const pending = [...cancellations, ...edits].filter(({ id }) => id !== currentId);
            const buttons = new Map(
                Array.from(
                    recovery.querySelectorAll<HTMLButtonElement>('button[data-recovery-id]'),
                    (button) => [button.dataset.recoveryId, button],
                ),
            );
            for (const window of pending) {
                const isEdit = pendingEdits.has(window.id);
                const key = `${isEdit ? 'edit' : 'cancel'}:${window.id}`;
                if (buttons.delete(key)) continue;
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.windowId = window.id;
                button.dataset.recoveryId = key;
                button.textContent = `${isEdit ? 'Finish coverage edit' : 'Check cancellation'} · ${dateRange(window)}`;
                button.setAttribute('aria-haspopup', 'dialog');
                button.setAttribute('aria-expanded', 'false');
                button.addEventListener('click', () => {
                    if (isEdit) void actions.openEdit(button, window.id);
                    else void openSettings(button, { ...window, shifts: [] });
                });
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
