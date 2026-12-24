import type { DatabaseSync } from 'node:sqlite';
import type {
    CoverageDisplay,
    CoverageDisplayWindow,
    PreviousCoverage,
    WindDownControl,
    WindDownReceipt,
} from '../contracts.ts';
import {
    type CoveragePlan,
    coverageLauncherName,
    coverageShifts,
    planCoverage,
} from './coverage-plan.ts';
import { CHATS_DESTINATION, LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

export const MAX_DAILY_SHIFTS = 366;

interface LauncherTarget {
    projectId: string;
    model: string;
    promptDigest: string;
}

export interface CoverageReceipt {
    taskId: string;
    nextRunAt: number | null;
    lastScheduledFor?: number | null;
}

export interface SavedCoverageWindow extends CoveragePlan {
    id: string;
    revision: number;
    project_id: string;
    model: string;
    prompt_digest: string;
    cancellation_requested_at: number | null;
    cancelled_at: number | null;
    effective_ends_at: number;
}

export interface SavedCoverageShift {
    id: number;
    occurrence: number;
    starts_at: number;
    ends_at: number;
    effective_ends_at: number;
    attempted_at: number | null;
    rejected_at: number | null;
    acknowledged: 0 | 1;
    acknowledged_task_id: string | null;
    native_task_id: string | null;
    next_run_at: number | null;
    last_scheduled_for: number | null;
    disable_attempted_at: number | null;
    disabled_at: number | null;
    missed_at: number | null;
    launcher_name: string;
}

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

interface LeadTarget {
    shift_id: number;
    lead_session_id: string | null;
    registered_at: number | null;
    native_task_id: string | null;
    active: 0 | 1;
    starts_at: number;
    launcher_name: string;
    project_id: string;
    model: string;
    prompt_digest: string;
}

export function requirePositiveInt(value: unknown, message: string): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
        throw new TaskBoardError(message);
    return value;
}

export function collectCoverageShifts(plan: CoveragePlan) {
    const shifts = [];
    for (const shift of coverageShifts(plan)) {
        if (shifts.length === MAX_DAILY_SHIFTS)
            throw new TaskBoardError('Reserve at most 366 daily coverage shifts at a time.');
        shifts.push(shift);
    }
    return shifts;
}

export function serializeCoverageFields(input: Record<string, unknown>, target?: LauncherTarget) {
    return JSON.stringify([
        input.mode,
        input.timezone,
        input.date_range,
        input.ends_on,
        input.ends_at_time,
        input.starts_now ?? false,
        ...(input.starts_now === true ? [] : [input.starts_on, input.starts_at_time]),
        ...(target ? [target.projectId, target.model, target.promptDigest] : []),
    ]);
}

export function prepareCoverageOverlap(database: DatabaseSync) {
    return database.prepare(`
        SELECT 1 FROM coverage_windows AS window
        WHERE id <> $id AND cancelled_at IS NULL AND superseded_at IS NULL
            AND (
                (starts_at < $ends AND ends_at > $starts)
                OR EXISTS (SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                    WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                        AND shift.starts_at < $ends AND shift.ends_at > $starts
                        AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL)
            )
        LIMIT 1
    `);
}

function receipt({ shift_id, requested_at, delivery }: WindDownReceipt): WindDownReceipt {
    return { shift_id, requested_at, delivery };
}

export function prepareCoverageStore(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const bumpRevision = db.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );
    const readRevision = db.prepare('SELECT coverage_revision FROM app_state WHERE id = 1');
    const overlap = prepareCoverageOverlap(db);
    const hasBlockingShift = db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.effective_ends_at > ?
            AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL LIMIT 1
    `);

    const readWindow = db.prepare(`
        SELECT id, revision, mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time,
            starts_at, ends_at, project_id, model, prompt_digest, request_fields,
            cancellation_requested_at, cancelled_at, effective_ends_at
        FROM coverage_effective_windows WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
    const readShifts = db.prepare(`
        SELECT id, occurrence, starts_at, ends_at, effective_ends_at, attempted_at, rejected_at, acknowledged,
            acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            disable_attempted_at, disabled_at, missed_at, launcher_name
        FROM coverage_shifts WHERE window_id = ? AND window_revision = ?
        ORDER BY starts_at, occurrence
    `);
    const displayWindow = db.prepare(`
        WITH candidates AS (
            SELECT window.id, window.revision, window.mode, window.timezone,
                window.starts_at, window.effective_ends_at AS ends_at,
                max(shift.starts_at <= $now AND shift.effective_ends_at > $now) AS active,
                min(shift.starts_at) FILTER (WHERE shift.starts_at > $now) AS next_start
            FROM coverage_effective_windows AS window
            JOIN coverage_revision_shifts AS membership
                ON membership.window_id = window.id AND membership.window_revision = window.revision
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE window.cancelled_at IS NULL AND window.staged_at IS NULL AND window.superseded_at IS NULL
                AND window.effective_ends_at > $now
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
            GROUP BY window.id, window.revision
        )
        SELECT id, revision, mode, timezone, starts_at, ends_at FROM candidates
        ORDER BY active DESC, CASE WHEN NOT active THEN next_start END NULLS LAST, starts_at, revision DESC
        LIMIT 1
    `);
    const displayShifts = db.prepare(`
        SELECT shift.starts_at, shift.effective_ends_at AS ends_at, shift.ends_at AS planned_ends_at,
            original.mode, original.timezone
        FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE membership.window_id = ? AND membership.window_revision = ? AND shift.native_task_id IS NOT NULL
            AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
        ORDER BY shift.starts_at
    `);
    const pendingWindow = db.prepare(`
        SELECT id FROM coverage_windows AS window WHERE ends_at > ? AND cancellation_requested_at IS NULL
            AND staged_at IS NULL AND superseded_at IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
            )
            AND EXISTS (
                SELECT 1 FROM coverage_shifts
                WHERE window_id = window.id AND window_revision = window.revision
                    AND native_task_id IS NULL AND (attempted_at IS NOT NULL OR starts_at > ?)
            )
        ORDER BY starts_at, revision DESC LIMIT 1
    `);
    const pendingCancellation = db.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE cancellation_requested_at IS NOT NULL AND cancelled_at IS NULL
        ORDER BY cancellation_requested_at, starts_at, id
    `);
    const previousCoverage = db.prepare(`
        SELECT mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time, starts_at
        FROM coverage_windows AS window
        WHERE staged_at IS NULL AND superseded_at IS NULL AND EXISTS (
            SELECT 1 FROM coverage_revision_shifts AS membership
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                AND shift.native_task_id IS NOT NULL
        )
        ORDER BY created_at DESC, rowid DESC LIMIT 1
    `);
    const pendingEdits = db.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE staged_at IS NOT NULL ORDER BY staged_at, id
    `);
    const insertWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, date_range
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertShift = db.prepare(`
        INSERT INTO coverage_shifts (window_id, window_revision, occurrence, starts_at, ends_at, launcher_name)
        VALUES (?, 1, ?, ?, ?, ?)
    `);
    const markAttempted = db.prepare(`
        UPDATE coverage_shifts SET attempted_at = ? WHERE id = ? AND attempted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at IS NULL
                    AND window.staged_at IS NULL AND window.superseded_at IS NULL
                    AND NOT EXISTS (
                        SELECT 1 FROM coverage_windows AS draft
                        WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
                    )
            )
    `);
    const markRejected = db.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0 AND native_task_id IS NULL
    `);
    const saveAcknowledgment = db.prepare(`
        UPDATE coverage_shifts SET acknowledged = 1, acknowledged_task_id = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0
            AND (native_task_id IS NULL OR native_task_id = ?)
    `);
    const markConfirmed = db.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ?
        WHERE id = ? AND starts_at = ? AND attempted_at IS NOT NULL AND native_task_id IS NULL
            AND (acknowledged = 0 OR acknowledged_task_id = ?)
    `);
    const readReceipt = db.prepare(
        'SELECT native_task_id, next_run_at, last_scheduled_for FROM coverage_shifts WHERE id = ?',
    );

    // Cancellation statements
    const cancelWindow = db.prepare(`
        SELECT revision, effective_ends_at AS ends_at, cancellation_requested_at, cancelled_at,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit
        FROM coverage_effective_windows AS window
        WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
    const waitingForWindDown = db.prepare(`
        SELECT 1 FROM coverage_windows AS window
        JOIN coverage_shifts AS active ON active.id = window.wind_down_cancel_shift_id
        WHERE window.id = ? AND window.revision = ? AND window.cancelled_at IS NULL
            AND active.effective_ends_at > ?
    `);
    const requestCancel = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
    const claimShiftDisable = db.prepare(`
        UPDATE coverage_shifts SET disable_attempted_at = ?
        WHERE id = ? AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND disable_attempted_at IS NULL AND starts_at > ?
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancelled_at IS NULL
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
                    AND NOT EXISTS (SELECT 1 FROM coverage_shifts AS active
                        WHERE active.id = window.wind_down_cancel_shift_id AND active.effective_ends_at > ?)
            )
    `);
    const confirmShiftDisable = db.prepare(`
        UPDATE coverage_shifts
        SET disabled_at = max(?, coalesce(disable_attempted_at, 0)),
            missed_at = max(?, starts_at)
        WHERE window_id = ? AND window_revision = ? AND id = ?
            AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
            )
    `);
    const finishCancel = db.prepare(`
        UPDATE coverage_windows AS window SET cancelled_at = max(?, cancellation_requested_at)
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NOT NULL
            AND cancelled_at IS NULL AND NOT EXISTS (
                SELECT 1 FROM coverage_shifts
                WHERE window_id = window.id AND window_revision = window.revision
                    AND starts_at > window.cancellation_requested_at
                    AND attempted_at IS NOT NULL AND disabled_at IS NULL AND missed_at IS NULL
            )
    `);

    // Wind-down statements
    const readWindDownTarget = db.prepare(`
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
    const reserveShiftWindDown = db.prepare(`
        UPDATE coverage_shifts SET wind_down_requested_at = ?, wind_down_delivery = 'unconfirmed'
        WHERE id = ? AND wind_down_requested_at IS NULL
    `);
    const reserveWindDownCancel = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?, wind_down_cancel_shift_id = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
    const settleWindDown = db.prepare(`
        UPDATE coverage_shifts SET wind_down_delivery = ?
        WHERE id = ? AND wind_down_requested_at = ? AND wind_down_delivery = 'unconfirmed'
    `);
    const readWindDownControl = db.prepare(`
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

    // Lead statements
    const readLeadTarget = db.prepare(`
        SELECT shift.id AS shift_id, shift.lead_session_id, shift.lead_registered_at AS registered_at,
            shift.native_task_id, shift.starts_at, shift.launcher_name,
            original.project_id, original.model, original.prompt_digest,
            (shift.starts_at <= $now AND $now < shift.effective_ends_at AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL AND EXISTS (
                    SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_windows AS window
                        ON window.id = membership.window_id AND window.revision = membership.window_revision
                    WHERE membership.shift_id = shift.id AND window.superseded_at IS NULL
                        AND window.staged_at IS NULL AND window.cancellation_requested_at IS NULL
                )) AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE shift.id = $id
    `);
    const otherLeadShift = db.prepare(
        'SELECT 1 FROM coverage_shifts WHERE lead_session_id = ? LIMIT 1',
    );
    const saveLead = db.prepare(
        'UPDATE coverage_shifts SET lead_session_id = ?, lead_registered_at = ? WHERE id = ?',
    );

    function getCoverage(id: string) {
        const row = readWindow.get(id);
        if (!row) throw new TaskBoardError('Coverage window not found.', 404);
        const { request_fields: _request, date_range, ...window } = row;
        const shifts = readShifts.all(id, window.revision) as unknown as SavedCoverageShift[];
        return {
            ...(window as unknown as SavedCoverageWindow),
            date_range: Boolean(date_range),
            shifts,
        };
    }

    function windDownTarget(window: string, shift: number) {
        requirePositiveInt(shift, 'A valid coverage shift ID is required.');
        const row = readWindDownTarget.get({ window, shift }) as unknown as ShiftTarget | undefined;
        if (!row) throw new TaskBoardError('Coverage shift not found.', 404);
        return row;
    }

    function activeAt(shift: ShiftTarget, stamp: number) {
        return shift.active && shift.starts_at <= stamp && stamp < shift.ends_at;
    }

    function leadCandidate(shiftId: unknown, caller: string, stamp = now()) {
        const id = requirePositiveInt(shiftId, 'A valid coverage shift ID is required.');
        const row = readLeadTarget.get({ now: stamp, id }) as unknown as LeadTarget | undefined;
        if (!row) throw new TaskBoardError('Coverage shift not found.', 404);
        if (row.lead_session_id !== null && row.lead_session_id !== caller)
            throw new TaskBoardError('This shift already has a registered Lead.', 409);
        if (row.lead_session_id === null && (!row.active || !row.native_task_id))
            throw new TaskBoardError(
                'Only an active shift with a confirmed launcher can register a Lead.',
                409,
            );
        return row;
    }

    return {
        getCoverage,
        pendingCoverage() {
            const time = now();
            const pending = pendingWindow.get(time, time);
            const previous = previousCoverage.get() as
                | (Omit<PreviousCoverage, 'date_range'> & { date_range: 0 | 1 })
                | undefined;
            return {
                window: pending ? getCoverage(pending.id as string) : null,
                previous: previous
                    ? { ...previous, date_range: Boolean(previous.date_range) }
                    : null,
                cancellations: pendingCancellation.all(),
                edits: pendingEdits.all(),
            };
        },
        coverageDisplay(): CoverageDisplay {
            const revision = readRevision.get()?.coverage_revision as number;
            const saved = displayWindow.get({ now: now() });
            if (!saved) return { revision, window: null };
            const { revision: windowRevision, ...window } = saved;
            const shifts = displayShifts
                .all(window.id, windowRevision)
                .map(({ starts_at, ends_at, planned_ends_at, mode, timezone }) => ({
                    starts_at: starts_at as number,
                    ends_at: ends_at as number,
                    ...(planned_ends_at !== ends_at
                        ? { planned_ends_at: planned_ends_at as number }
                        : {}),
                    ...(mode === window.mode
                        ? {}
                        : { mode: mode as CoverageDisplayWindow['mode'] }),
                    ...(timezone === window.timezone ? {} : { timezone: timezone as string }),
                }));
            return {
                revision,
                window: { ...(window as Omit<CoverageDisplayWindow, 'shifts'>), shifts },
            };
        },
        reserveCoverage(id: string, input: Record<string, unknown>, target: LauncherTarget) {
            if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
                throw new TaskBoardError('A valid coverage reservation ID is required.');
            if (target.projectId !== CHATS_DESTINATION)
                throw new TaskBoardError('Choose the Desktop Chats destination for coverage.', 409);
            const requestFields = serializeCoverageFields(input, target);
            return write(() => {
                const priorWindow = readWindow.get(id);
                if (priorWindow) {
                    if (priorWindow.request_fields !== requestFields)
                        throw new TaskBoardError(
                            'This coverage reservation already has different settings.',
                            409,
                        );
                    return getCoverage(id);
                }
                const window = planCoverage(input, now());
                if (overlap.get({ id, ends: window.ends_at, starts: window.starts_at }))
                    throw new TaskBoardError(
                        'A coverage window is already reserved for this time.',
                        409,
                    );
                const shifts = collectCoverageShifts(window);
                insertWindow.run(
                    id,
                    requestFields,
                    window.mode,
                    window.timezone,
                    window.starts_on,
                    window.starts_at_time,
                    window.ends_on,
                    window.ends_at_time,
                    window.starts_at,
                    window.ends_at,
                    target.projectId,
                    target.model,
                    target.promptDigest,
                    Number(window.date_range),
                );
                for (const [index, shift] of shifts.entries()) {
                    const occurrence = index + 1;
                    insertShift.run(
                        id,
                        occurrence,
                        shift.starts_at,
                        shift.ends_at,
                        coverageLauncherName(id, 1, occurrence),
                    );
                }
                bumpRevision.run();
                return getCoverage(id);
            });
        },
        claimCoverageLauncher(shiftId: number) {
            return write(() => {
                const claimed = markAttempted.run(now(), shiftId).changes === 1;
                if (claimed) bumpRevision.run();
                return claimed;
            });
        },
        rejectCoverageLauncher(shiftId: number) {
            write(() => {
                if (markRejected.run(now(), shiftId).changes === 1) bumpRevision.run();
            });
        },
        noteCoverageAcknowledgment(shiftId: number, taskId: string | null) {
            write(() => {
                if (saveAcknowledgment.run(taskId, shiftId, taskId).changes !== 1)
                    throw new TaskBoardError(
                        'The native acknowledgment does not match the saved shift.',
                        409,
                    );
                bumpRevision.run();
            });
        },
        confirmCoverageLauncher(
            shiftId: number,
            { taskId, nextRunAt, lastScheduledFor = null }: CoverageReceipt,
        ) {
            const scheduledFor = nextRunAt ?? lastScheduledFor;
            if (!taskId || scheduledFor === null || !Number.isSafeInteger(scheduledFor))
                throw new TaskBoardError(
                    'The native launcher has no confirmed scheduled time.',
                    409,
                );
            return write(() => {
                const confirmed =
                    markConfirmed.run(
                        taskId,
                        nextRunAt,
                        lastScheduledFor,
                        shiftId,
                        scheduledFor,
                        taskId,
                    ).changes === 1;
                if (confirmed) {
                    bumpRevision.run();
                    return true;
                }
                const saved = readReceipt.get(shiftId);
                if (
                    saved?.native_task_id === taskId &&
                    saved.next_run_at === nextRunAt &&
                    saved.last_scheduled_for === lastScheduledFor
                )
                    return false;
                throw new TaskBoardError(
                    'The native launcher does not match the saved shift.',
                    409,
                );
            });
        },
        cancellationAwaitingWindDown(id: string, revision: number) {
            return Boolean(waitingForWindDown.get(id, revision, now()));
        },
        reserveCancellation(id: string, expectedRevision: unknown) {
            const revision = requirePositiveInt(
                expectedRevision,
                'A coverage revision is required.',
            );
            write(() => {
                const window = cancelWindow.get(id);
                if (!window) throw new TaskBoardError('Coverage window not found.', 404);
                if (window.revision !== revision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest window.',
                        409,
                    );
                if (window.cancelled_at !== null) return;
                if (window.has_edit)
                    throw new TaskBoardError(
                        'Check the pending edit before cancelling coverage.',
                        409,
                    );
                const stamp = now();
                if (waitingForWindDown.get(id, revision, stamp))
                    throw new TaskBoardError(
                        'Cancellation is waiting for wind-down or the scheduled cutoff.',
                        409,
                    );
                if (window.cancellation_requested_at === null) {
                    if ((window.ends_at as number) <= stamp)
                        throw new TaskBoardError('This coverage window has already ended.', 409);
                    if (hasBlockingShift.get(id, revision, stamp + LAUNCHER_LEAD_TIME_MS, stamp))
                        throw new TaskBoardError(
                            'A shift is active or about to start. Check it before cancelling.',
                            409,
                        );
                    requestCancel.run(stamp, id, revision);
                    bumpRevision.run();
                }
                if (finishCancel.run(stamp, id, revision).changes) bumpRevision.run();
            });
        },
        claimDisable(id: number, taskId: string) {
            return write(() => {
                const stamp = now();
                const claimed =
                    claimShiftDisable.run(stamp, id, taskId, stamp + LAUNCHER_LEAD_TIME_MS, stamp)
                        .changes === 1;
                if (claimed) bumpRevision.run();
                return claimed;
            });
        },
        confirmCancellation(
            id: string,
            revision: number,
            shift: number,
            taskId: string,
            result: 'disabled' | 'missed',
        ) {
            write(() => {
                const stamp = now();
                const disabled = result === 'disabled' ? stamp : null;
                const missed = result === 'missed' ? stamp : null;
                if (confirmShiftDisable.run(disabled, missed, id, revision, shift, taskId).changes)
                    bumpRevision.run();
                if (finishCancel.run(stamp, id, revision).changes) bumpRevision.run();
            });
        },
        windDownControl(window: string): WindDownControl | null {
            const saved = readWindDownControl.get({ window, now: now() }) as unknown as
                | (WindDownReceipt & { starts_at: number; active: 0 | 1; has_lead: 0 | 1 })
                | undefined;
            if (!saved) return null;
            const eligible = Boolean(saved.active && saved.has_lead);
            return {
                ...receipt(saved),
                starts_at: saved.starts_at,
                active: Boolean(saved.active),
                can_request: eligible && saved.delivery === null,
                can_cancel: eligible,
            };
        },
        readWindDown(window: string, shift: number) {
            return receipt(windDownTarget(window, shift));
        },
        reserveWindDown(window: string, shift: number, expectedRevision: unknown, cancel = false) {
            const revision = requirePositiveInt(
                expectedRevision,
                'A coverage revision is required.',
            );
            return write(() => {
                const current = windDownTarget(window, shift);
                const reserveCancel = cancel && current.cancelling_shift_id !== shift;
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
                    hasBlockingShift.get(window, revision, stamp + LAUNCHER_LEAD_TIME_MS, stamp)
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
                        hasBlockingShift.get(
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
                    reserveWindDownCancel.run(stamp, shift, window, current.revision);
                    bumpRevision.run();
                }
                if (current.requested_at !== null) return { receipt: receipt(current), send: null };
                reserveShiftWindDown.run(stamp, shift);
                bumpRevision.run();
                return {
                    receipt: receipt(windDownTarget(window, shift)),
                    send: {
                        sessionId: current.session_id,
                        projectId: current.project_id,
                        requestedAt: stamp,
                    },
                };
            });
        },
        assertWindDownActive(window: string, shift: number, requestedAt: number) {
            const current = windDownTarget(window, shift);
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
                if (
                    delivery !== 'unconfirmed' &&
                    settleWindDown.run(delivery, shift, requestedAt).changes
                )
                    bumpRevision.run();
                return receipt(windDownTarget(window, shift));
            });
        },
        leadCandidate,
        registerCoverageLead(shiftId: number, taskId: string, sessionId: string) {
            return write(() => {
                const stamp = now();
                const current = leadCandidate(shiftId, sessionId, stamp);
                if (current.lead_session_id === sessionId) return current.registered_at;
                if (current.native_task_id !== taskId || otherLeadShift.get(sessionId))
                    throw new TaskBoardError(
                        'This chat does not match the shift’s verified Lead.',
                        409,
                    );
                saveLead.run(sessionId, stamp, shiftId);
                bumpRevision.run();
                return stamp;
            });
        },
    };
}
