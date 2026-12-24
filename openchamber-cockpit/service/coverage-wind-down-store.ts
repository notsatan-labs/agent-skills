import type { DatabaseSync } from 'node:sqlite';
import type { WindDownControl, WindDownReceipt } from '../contracts.ts';
import { prepareBlockingCoverageShift } from './coverage-cancellation-store.ts';
import { LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

type WindDownDelivery = NonNullable<WindDownReceipt['delivery']>;

interface ShiftTarget {
    shift_id: number;
    revision: number;
    session_id: string | null;
    project_id: string;
    starts_at: number;
    ends_at: number;
    window_ends_at: number;
    delivery: WindDownDelivery | null;
    requested_at: number | null;
    active: 0 | 1;
    cancelling_shift_id: number | null;
    has_edit: 0 | 1;
}

function receipt({ shift_id, requested_at, delivery }: WindDownReceipt): WindDownReceipt {
    return { shift_id, requested_at, delivery };
}

export function prepareCoverageWindDown(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const read = db.prepare(`
        SELECT shift.id AS shift_id, window.revision, shift.lead_session_id AS session_id,
            original.project_id, shift.starts_at, shift.effective_ends_at AS ends_at,
            window.effective_ends_at AS window_ends_at,
            shift.wind_down_delivery AS delivery, shift.wind_down_requested_at AS requested_at,
            window.wind_down_cancel_shift_id AS cancelling_shift_id,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit,
            (window.cancelled_at IS NULL AND (window.cancellation_requested_at IS NULL
                OR window.wind_down_cancel_shift_id = shift.id)
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL) AS active
        FROM coverage_revision_shifts AS membership
        JOIN coverage_effective_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE window.id = $window AND shift.id = $shift AND window.superseded_at IS NULL AND window.staged_at IS NULL
    `);
    const reserve = db.prepare(`
        UPDATE coverage_shifts SET wind_down_requested_at = ?, wind_down_delivery = 'unconfirmed'
        WHERE id = ? AND wind_down_requested_at IS NULL
    `);
    const reserveCancellation = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?, wind_down_cancel_shift_id = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
    const settle = db.prepare(`
        UPDATE coverage_shifts SET wind_down_delivery = ?
        WHERE id = ? AND wind_down_requested_at = ? AND wind_down_delivery = 'unconfirmed'
    `);
    const control = db.prepare(`
        WITH candidates AS (
            SELECT shift.id AS shift_id, shift.starts_at, shift.wind_down_requested_at AS requested_at,
                shift.wind_down_delivery AS delivery, shift.lead_session_id IS NOT NULL AS has_lead,
                (window.cancelled_at IS NULL AND (window.cancellation_requested_at IS NULL
                    OR window.wind_down_cancel_shift_id = shift.id) AND shift.starts_at <= $now
                    AND $now < shift.effective_ends_at AND shift.native_task_id IS NOT NULL
                    AND shift.disabled_at IS NULL AND shift.missed_at IS NULL) AS active
            FROM coverage_revision_shifts AS membership
            JOIN coverage_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE window.id = $window AND window.superseded_at IS NULL AND window.staged_at IS NULL
        )
        SELECT * FROM candidates WHERE active OR requested_at IS NOT NULL
        ORDER BY active DESC, shift_id DESC LIMIT 1
    `);
    const bump = db.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );
    const hasActiveOrImminentShift = prepareBlockingCoverageShift(db);

    function target(window: string, shift: number) {
        if (!Number.isSafeInteger(shift) || shift < 1)
            throw new TaskBoardError('A valid coverage shift ID is required.');
        const row = read.get({ window, shift }) as unknown as ShiftTarget | undefined;
        if (!row) throw new TaskBoardError('Coverage shift not found.', 404);
        return row;
    }

    function activeAt(shift: ShiftTarget, stamp: number) {
        return shift.active && shift.starts_at <= stamp && stamp < shift.ends_at;
    }

    return {
        windDownControl(window: string, allowWindDown: boolean): WindDownControl | null {
            const saved = control.get({ window, now: now() }) as unknown as
                | (WindDownReceipt & { starts_at: number; active: 0 | 1; has_lead: 0 | 1 })
                | undefined;
            if (!saved) return null;
            const eligible = allowWindDown && Boolean(saved.active && saved.has_lead);
            return {
                ...receipt(saved),
                starts_at: saved.starts_at,
                active: Boolean(saved.active),
                can_request: eligible && saved.delivery === null,
                can_cancel: eligible,
            };
        },
        readWindDown(window: string, shift: number) {
            return receipt(target(window, shift));
        },
        reserveWindDown(window: string, shift: number, revision: unknown, cancelWindow = false) {
            if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1)
                throw new TaskBoardError('A coverage revision is required.');
            return write(() => {
                const current = target(window, shift);
                const reserveCancel = cancelWindow && current.cancelling_shift_id !== shift;
                if (current.requested_at !== null && !reserveCancel)
                    return { receipt: receipt(current), send: null };
                if (current.revision !== revision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest window.',
                        409,
                    );
                const stamp = now();
                if (reserveCancel && current.window_ends_at <= stamp)
                    throw new TaskBoardError('This coverage window has already ended.', 409);
                const endedByRequest =
                    reserveCancel && current.active && current.delivery === 'accepted';
                if (
                    endedByRequest &&
                    hasActiveOrImminentShift.get(
                        window,
                        revision,
                        stamp + LAUNCHER_LEAD_TIME_MS,
                        stamp,
                    )
                )
                    throw new TaskBoardError(
                        'Another shift is active or about to start. Check the latest window.',
                        409,
                    );
                if (!endedByRequest && !activeAt(current, stamp))
                    throw new TaskBoardError('Only an active confirmed shift can wind down.', 409);
                if (!current.session_id)
                    throw new TaskBoardError('The current shift has no verified Lead.', 409);
                if (reserveCancel) {
                    if (current.has_edit)
                        throw new TaskBoardError(
                            'Check the pending edit before cancelling coverage.',
                            409,
                        );
                    if (
                        !endedByRequest &&
                        hasActiveOrImminentShift.get(
                            window,
                            revision,
                            current.ends_at + LAUNCHER_LEAD_TIME_MS,
                            current.ends_at,
                        )
                    )
                        throw new TaskBoardError(
                            'The next shift starts too close to cutoff. End this shift before cancelling the window.',
                            409,
                        );
                    reserveCancellation.run(stamp, shift, window, current.revision);
                    bump.run();
                }
                if (current.requested_at !== null) return { receipt: receipt(current), send: null };
                reserve.run(stamp, shift);
                bump.run();
                return {
                    receipt: receipt(target(window, shift)),
                    send: {
                        sessionId: current.session_id,
                        projectId: current.project_id,
                        requestedAt: stamp,
                    },
                };
            });
        },
        assertWindDownActive(window: string, shift: number, requestedAt: number) {
            const current = target(window, shift);
            if (
                !activeAt(current, now()) ||
                current.requested_at !== requestedAt ||
                current.delivery !== 'unconfirmed'
            )
                throw new TaskBoardError('The shift is no longer eligible for wind-down.', 409);
        },
        finishWindDown(
            window: string,
            shift: number,
            requestedAt: number,
            delivery: WindDownDelivery,
        ) {
            return write(() => {
                if (delivery !== 'unconfirmed' && settle.run(delivery, shift, requestedAt).changes)
                    bump.run();
                return receipt(target(window, shift));
            });
        },
    };
}
