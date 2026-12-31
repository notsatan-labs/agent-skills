import type { DatabaseSync } from 'node:sqlite';
import type {
    CoverageDisplay,
    CoverageDisplayWindow,
    CoverageReservation,
    PreviousCoverage,
} from '../contracts.ts';
import type { CoveragePlan, CoverageShiftWindow } from './coverage-plan.ts';
import { CHATS_DESTINATION, LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

interface LauncherTarget {
    projectId: string;
    model: string;
    promptDigest: string;
}

export interface SavedCoverageShift {
    id: number;
    window_id: string;
    occurrence: number;
    mode: CoveragePlan['mode'];
    timezone: string;
    starts_at: number;
    ends_at: number;
    effective_ends_at: number;
    launcher_name: string;
    native_task_id: string | null;
    disabled_at: number | null;
    lead_session_id: string | null;
    lead_registered_at: number | null;
    wind_down_task_id: string | null;
    ended_at: number | null;
    wind_down_requested_at: number | null;
    wind_down_completed_at: number | null;
    sessions_stopped_at: number | null;
}

export interface SavedCoverageWindow extends CoveragePlan {
    id: string;
    revision: number;
    project_id: string;
    model: string;
    prompt_digest: string;
    cancelled_at: number | null;
    shifts: SavedCoverageShift[];
}

export interface ShiftEditDiff {
    keep: { shift: SavedCoverageShift; ends_at: number }[];
    move: { shift: SavedCoverageShift; starts_at: number; ends_at: number }[];
    create: { starts_at: number; ends_at: number }[];
    remove: SavedCoverageShift[];
}

interface LeadTarget {
    shift_id: number;
    window_id: string;
    lead_session_id: string | null;
    registered_at: number | null;
    native_task_id: string | null;
    active: 0 | 1;
    starts_at: number;
    ends_at: number;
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

export function planFutureLaunchers(
    stored: readonly SavedCoverageShift[],
    requested: readonly CoverageShiftWindow[],
    now: number,
): ShiftEditDiff {
    if (requested.some(({ starts_at }) => starts_at <= now))
        throw new TaskBoardError('Edited launch times must be in the future.');
    const active = stored.find(
        ({ disabled_at, starts_at, effective_ends_at }) =>
            disabled_at === null && starts_at <= now && now < effective_ends_at,
    );
    if (active && requested.some(({ starts_at }) => starts_at < active.effective_ends_at))
        throw new TaskBoardError('New shifts must start after the current shift ends.', 409);

    const future = stored.filter(
        ({ disabled_at, starts_at }) => disabled_at === null && starts_at > now,
    );
    const existing = new Map(future.map((shift) => [shift.starts_at, shift]));
    const requestedStarts = new Set(requested.map(({ starts_at }) => starts_at));
    const movable = future
        .filter(
            ({ starts_at, native_task_id }) => native_task_id && !requestedStarts.has(starts_at),
        )
        .sort((a, b) => a.starts_at - b.starts_at);
    if (movable.some(({ starts_at }) => starts_at <= now + LAUNCHER_LEAD_TIME_MS))
        throw new TaskBoardError('An upcoming launcher is too close to its start to change.', 409);

    const keep: ShiftEditDiff['keep'] = [];
    const move: ShiftEditDiff['move'] = [];
    const create: ShiftEditDiff['create'] = [];
    for (const next of [...requested].sort((a, b) => a.starts_at - b.starts_at)) {
        const same = existing.get(next.starts_at);
        if (same?.native_task_id) {
            keep.push({ shift: same, ends_at: next.ends_at });
            continue;
        }
        if (next.starts_at <= now + LAUNCHER_LEAD_TIME_MS)
            throw new TaskBoardError('Choose a new launch time more than 15 seconds away.');
        const reusable = movable.shift();
        if (reusable)
            move.push({ shift: reusable, starts_at: next.starts_at, ends_at: next.ends_at });
        else create.push(next);
    }
    return { keep, move, create, remove: movable };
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

    const readWindow = db.prepare(`
        SELECT id, revision, mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time,
            starts_at, ends_at, project_id, model, prompt_digest, cancelled_at
        FROM coverage_windows WHERE id = ?
    `);
    const readShifts = db.prepare(`
        SELECT id, window_id, occurrence, mode, timezone, starts_at, ends_at, effective_ends_at,
            launcher_name, native_task_id, disabled_at, lead_session_id, lead_registered_at,
            wind_down_task_id, ended_at, wind_down_requested_at, wind_down_completed_at, sessions_stopped_at
        FROM coverage_shifts WHERE window_id = ?
        ORDER BY starts_at, occurrence
    `);
    const checkShiftOverlap = db.prepare(`
        SELECT 1 FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE window.id <> $exclude AND window.cancelled_at IS NULL
            AND shift.disabled_at IS NULL AND shift.native_task_id IS NOT NULL
            AND shift.starts_at < $ends AND shift.effective_ends_at > $starts
        LIMIT 1
    `);
    const displayWindow = db.prepare(`
        WITH candidates AS (
            SELECT window.id, window.mode, window.timezone,
                min(shift.starts_at) AS starts_at,
                max(shift.effective_ends_at) AS ends_at,
                max(shift.starts_at <= $now AND shift.effective_ends_at > $now) AS active,
                min(shift.starts_at) FILTER (WHERE shift.starts_at > $now) AS next_start
            FROM coverage_windows AS window
            JOIN coverage_shifts AS shift ON shift.window_id = window.id
            WHERE window.cancelled_at IS NULL
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
            GROUP BY window.id
            HAVING max(shift.effective_ends_at) > $now
        )
        SELECT id, mode, timezone, starts_at, ends_at FROM candidates
        ORDER BY active DESC, CASE WHEN NOT active THEN next_start END NULLS LAST, starts_at
        LIMIT 1
    `);
    const displayShifts = db.prepare(`
        SELECT starts_at, effective_ends_at AS ends_at, ends_at AS planned_ends_at, mode, timezone
        FROM coverage_shifts
        WHERE window_id = ? AND native_task_id IS NOT NULL AND disabled_at IS NULL
        ORDER BY starts_at
    `);
    const previousCoverage = db.prepare(`
        SELECT mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time, starts_at
        FROM coverage_windows AS window
        WHERE EXISTS (
            SELECT 1 FROM coverage_shifts WHERE window_id = window.id AND native_task_id IS NOT NULL
        )
        ORDER BY created_at DESC, rowid DESC LIMIT 1
    `);
    const insertWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, mode, timezone, date_range, starts_on, starts_at_time,
            ends_on, ends_at_time, starts_at, ends_at, project_id, model, prompt_digest
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertShift = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, occurrence, mode, timezone, starts_at, ends_at, launcher_name, native_task_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateWindow = db.prepare(`
        UPDATE coverage_windows
        SET revision = revision + 1, mode = ?, timezone = ?, date_range = ?,
            starts_on = ?, starts_at_time = ?, ends_on = ?, ends_at_time = ?,
            starts_at = ?, ends_at = ?
        WHERE id = ? AND revision = ? AND cancelled_at IS NULL
    `);
    const updateShiftBounds = db.prepare(`
        UPDATE coverage_shifts SET starts_at = ?, ends_at = ?, mode = ?, timezone = ?
        WHERE id = ? AND window_id = ?
    `);
    const disableShiftRow = db.prepare(`
        UPDATE coverage_shifts SET disabled_at = ? WHERE id = ? AND window_id = ? AND disabled_at IS NULL
    `);
    const maxOccurrence = db.prepare(
        'SELECT coalesce(max(occurrence), 0) AS max_occ FROM coverage_shifts WHERE window_id = ?',
    );
    const endShiftRow = db.prepare(`
        UPDATE coverage_shifts
        SET ended_at = ?, wind_down_requested_at = coalesce(wind_down_requested_at, ?)
        WHERE id = ? AND window_id = ? AND ended_at IS NULL AND starts_at <= ? AND ? < ends_at
    `);
    const handoffStaleShift = db.prepare(`
        UPDATE coverage_shifts
        SET ended_at = coalesce(ended_at, min(?, ends_at)), wind_down_requested_at = ?
        WHERE id = ? AND wind_down_requested_at IS NULL AND wind_down_completed_at IS NULL
    `);
    const cancelWindowRow = db.prepare(`
        UPDATE coverage_windows SET cancelled_at = ?
        WHERE id = ? AND revision = ? AND cancelled_at IS NULL
    `);
    const readLeadTarget = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.lead_session_id,
            shift.lead_registered_at AS registered_at, shift.native_task_id,
            shift.starts_at, shift.ends_at, shift.launcher_name,
            window.project_id, window.model, window.prompt_digest,
            (window.cancelled_at IS NULL AND shift.disabled_at IS NULL
                AND shift.starts_at <= $now AND $now < shift.effective_ends_at) AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.id = $id
    `);
    const readActiveLeadTarget = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.lead_session_id,
            shift.lead_registered_at AS registered_at, shift.native_task_id,
            shift.starts_at, shift.ends_at, shift.launcher_name,
            window.project_id, window.model, window.prompt_digest,
            1 AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE window.cancelled_at IS NULL AND shift.disabled_at IS NULL
            AND shift.native_task_id IS NOT NULL
            AND shift.starts_at <= $now AND $now < shift.effective_ends_at
        ORDER BY shift.starts_at DESC LIMIT 1
    `);
    const readStaleLeads = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.lead_session_id,
            shift.wind_down_task_id, window.project_id
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.id <> ? AND shift.starts_at < ?
            AND shift.lead_session_id IS NOT NULL
            AND shift.ended_at IS NULL AND shift.wind_down_completed_at IS NULL
    `);
    const otherLeadShift = db.prepare(`
        SELECT 1 FROM coverage_shifts WHERE lead_session_id = ?
        UNION ALL
        SELECT 1 FROM fleet_runs WHERE worker_session_id = ?
        LIMIT 1
    `);
    const saveLead = db.prepare(
        'UPDATE coverage_shifts SET lead_session_id = ?, lead_registered_at = ? WHERE id = ?',
    );
    const saveWindDownTask = db.prepare(`
        UPDATE coverage_shifts SET wind_down_task_id = ?
        WHERE id = ? AND ended_at IS NULL AND wind_down_task_id IS NULL
    `);
    const readLeadBySession = db.prepare(`
        SELECT shift.id AS shift_id, shift.window_id, shift.starts_at, shift.ends_at,
            shift.ended_at, shift.wind_down_task_id, shift.wind_down_completed_at,
            window.project_id, window.cancelled_at
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.lead_session_id = ?
    `);
    const markWindDownComplete = db.prepare(`
        UPDATE coverage_shifts
        SET wind_down_completed_at = ?,
            ended_at = coalesce(ended_at, min(?, ends_at))
        WHERE id = ? AND wind_down_completed_at IS NULL
    `);
    const readPendingForceStops = db.prepare(`
        SELECT shift.id AS shift_id, shift.lead_session_id, shift.ends_at,
            shift.wind_down_requested_at, shift.wind_down_completed_at,
            window.project_id
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.lead_session_id IS NOT NULL AND shift.sessions_stopped_at IS NULL
    `);
    const markStopped = db.prepare(`
        UPDATE coverage_shifts
        SET sessions_stopped_at = ?,
            wind_down_completed_at = coalesce(wind_down_completed_at, ?),
            ended_at = coalesce(ended_at, min(?, ends_at))
        WHERE id = ? AND sessions_stopped_at IS NULL
    `);
    const callerCompletedShift = db.prepare(`
        SELECT EXISTS (
            SELECT 1 FROM coverage_shifts WHERE lead_session_id = $caller AND wind_down_completed_at IS NOT NULL
            UNION ALL
            SELECT 1 FROM fleet_runs AS f JOIN coverage_shifts AS s ON s.id = f.shift_id
            WHERE f.worker_session_id = $caller AND (s.wind_down_completed_at IS NOT NULL OR f.hidden_at IS NOT NULL)
        ) AS has_completed,
        EXISTS (
            SELECT 1 FROM coverage_shifts WHERE lead_session_id = $caller AND wind_down_completed_at IS NULL
            UNION ALL
            SELECT 1 FROM fleet_runs AS f JOIN coverage_shifts AS s ON s.id = f.shift_id
            WHERE f.worker_session_id = $caller AND s.wind_down_completed_at IS NULL AND f.hidden_at IS NULL
        ) AS has_open
    `);

    function getCoverage(id: string): SavedCoverageWindow {
        const row = readWindow.get(id);
        if (!row) throw new TaskBoardError('Coverage window not found.', 404);
        const { date_range, ...window } = row;
        const shifts = readShifts.all(id) as unknown as SavedCoverageShift[];
        return {
            ...(window as unknown as Omit<SavedCoverageWindow, 'date_range' | 'shifts'>),
            date_range: Boolean(date_range),
            shifts,
        };
    }

    function toReservation(window: SavedCoverageWindow): CoverageReservation {
        const stamp = now();
        const active = window.shifts.find(
            (shift) =>
                window.cancelled_at === null &&
                shift.disabled_at === null &&
                shift.native_task_id !== null &&
                shift.starts_at <= stamp &&
                stamp < shift.effective_ends_at,
        );
        return {
            id: window.id,
            revision: window.revision,
            mode: window.mode,
            timezone: window.timezone,
            date_range: window.date_range,
            starts_on: window.starts_on,
            starts_at_time: window.starts_at_time,
            ends_on: window.ends_on,
            ends_at_time: window.ends_at_time,
            starts_at: window.starts_at,
            ends_at: window.ends_at,
            cancelled_at: window.cancelled_at,
            active_shift: active
                ? {
                      shift_id: active.id,
                      starts_at: active.starts_at,
                      ends_at: active.ends_at,
                      has_lead: active.lead_session_id !== null,
                      ended_at: active.ended_at,
                  }
                : null,
            shifts: window.shifts.map(
                ({
                    id,
                    occurrence,
                    starts_at,
                    ends_at,
                    effective_ends_at,
                    native_task_id,
                    disabled_at,
                }) => ({
                    id,
                    occurrence,
                    starts_at,
                    ends_at,
                    effective_ends_at,
                    native_task_id,
                    disabled_at,
                }),
            ),
        };
    }

    function leadCandidate(shiftId: unknown, caller: string, stamp = now()) {
        const row =
            shiftId === undefined
                ? (readActiveLeadTarget.get({ now: stamp }) as unknown as LeadTarget | undefined)
                : (readLeadTarget.get({
                      now: stamp,
                      id: requirePositiveInt(shiftId, 'A valid coverage shift ID is required.'),
                  }) as unknown as LeadTarget | undefined);
        if (!row) {
            throw new TaskBoardError(
                shiftId === undefined
                    ? 'No active coverage shift found.'
                    : 'Coverage shift not found.',
                shiftId === undefined ? 409 : 404,
            );
        }
        if (row.lead_session_id !== null && row.lead_session_id !== caller)
            throw new TaskBoardError('This shift already has a registered Lead.', 409);
        if (!row.active || !row.native_task_id)
            throw new TaskBoardError(
                'SHIFT_ENDED: This On-Call shift is not active. Stop calling Cockpit.',
                409,
            );
        return row;
    }

    return {
        getCoverage,
        coverageReservation: (id: string) => toReservation(getCoverage(id)),
        coverageSetup() {
            const previous = previousCoverage.get() as
                | (Omit<PreviousCoverage, 'date_range'> & { date_range: 0 | 1 })
                | undefined;
            return {
                previous: previous
                    ? { ...previous, date_range: Boolean(previous.date_range) }
                    : null,
            };
        },
        coverageDisplay(): CoverageDisplay {
            const revision = readRevision.get()?.coverage_revision as number;
            const saved = displayWindow.get({ now: now() });
            if (!saved) return { revision, window: null };
            const shifts = displayShifts
                .all(saved.id)
                .map(({ starts_at, ends_at, planned_ends_at, mode, timezone }) => ({
                    starts_at: starts_at as number,
                    ends_at: ends_at as number,
                    ...(planned_ends_at !== ends_at
                        ? { planned_ends_at: planned_ends_at as number }
                        : {}),
                    ...(mode === saved.mode ? {} : { mode: mode as CoverageDisplayWindow['mode'] }),
                    ...(timezone === saved.timezone ? {} : { timezone: timezone as string }),
                }));
            return {
                revision,
                window: { ...(saved as Omit<CoverageDisplayWindow, 'shifts'>), shifts },
            };
        },
        assertNoCoverageOverlap(excludeId: string, shifts: readonly CoverageShiftWindow[]) {
            for (const shift of shifts) {
                if (
                    checkShiftOverlap.get({
                        exclude: excludeId,
                        starts: shift.starts_at,
                        ends: shift.ends_at,
                    })
                ) {
                    throw new TaskBoardError(
                        'A coverage window is already scheduled for this time.',
                        409,
                    );
                }
            }
        },
        saveCoverageWindow(
            id: string,
            plan: CoveragePlan,
            target: LauncherTarget,
            shifts: {
                occurrence: number;
                starts_at: number;
                ends_at: number;
                launcher_name: string;
                native_task_id: string;
            }[],
        ) {
            if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
                throw new TaskBoardError('A valid coverage reservation ID is required.');
            if (target.projectId !== CHATS_DESTINATION)
                throw new TaskBoardError('Choose the Desktop Chats destination for coverage.', 409);
            return write(() => {
                insertWindow.run(
                    id,
                    plan.mode,
                    plan.timezone,
                    Number(plan.date_range),
                    plan.starts_on,
                    plan.starts_at_time,
                    plan.ends_on,
                    plan.ends_at_time,
                    plan.starts_at,
                    plan.ends_at,
                    target.projectId,
                    target.model,
                    target.promptDigest,
                );
                for (const shift of shifts) {
                    insertShift.run(
                        id,
                        shift.occurrence,
                        plan.mode,
                        plan.timezone,
                        shift.starts_at,
                        shift.ends_at,
                        shift.launcher_name,
                        shift.native_task_id,
                    );
                }
                bumpRevision.run();
                return toReservation(getCoverage(id));
            });
        },
        nextCoverageOccurrence(id: string): number {
            return ((maxOccurrence.get(id)?.max_occ as number) ?? 0) + 1;
        },
        markShiftsDisabled(windowId: string, shiftIds: readonly number[]) {
            write(() => {
                const stamp = now();
                for (const shiftId of shiftIds) disableShiftRow.run(stamp, shiftId, windowId);
                bumpRevision.run();
            });
        },
        commitCoverageEdit(
            id: string,
            expectedRevision: number,
            plan: CoveragePlan,
            changes: {
                kept: { id: number; ends_at: number }[];
                moved: { id: number; starts_at: number; ends_at: number }[];
                removed: number[];
                created: {
                    occurrence: number;
                    starts_at: number;
                    ends_at: number;
                    launcher_name: string;
                    native_task_id: string;
                }[];
            },
        ) {
            return write(() => {
                const stamp = now();
                const updated = updateWindow.run(
                    plan.mode,
                    plan.timezone,
                    Number(plan.date_range),
                    plan.starts_on,
                    plan.starts_at_time,
                    plan.ends_on,
                    plan.ends_at_time,
                    plan.starts_at,
                    plan.ends_at,
                    id,
                    expectedRevision,
                );
                if (updated.changes !== 1)
                    throw new TaskBoardError(
                        'Coverage settings changed. Refresh and try again.',
                        409,
                    );
                for (const shiftId of changes.removed) disableShiftRow.run(stamp, shiftId, id);
                for (const item of changes.kept) {
                    const existing = getCoverage(id).shifts.find((s) => s.id === item.id);
                    if (existing)
                        updateShiftBounds.run(
                            existing.starts_at,
                            item.ends_at,
                            plan.mode,
                            plan.timezone,
                            item.id,
                            id,
                        );
                }
                for (const item of changes.moved) {
                    updateShiftBounds.run(
                        item.starts_at,
                        item.ends_at,
                        plan.mode,
                        plan.timezone,
                        item.id,
                        id,
                    );
                }
                for (const item of changes.created) {
                    insertShift.run(
                        id,
                        item.occurrence,
                        plan.mode,
                        plan.timezone,
                        item.starts_at,
                        item.ends_at,
                        item.launcher_name,
                        item.native_task_id,
                    );
                }
                bumpRevision.run();
                return toReservation(getCoverage(id));
            });
        },
        endActiveShift(windowId: string, shiftId: unknown) {
            const id = requirePositiveInt(shiftId, 'A valid coverage shift ID is required.');
            return write(() => {
                const window = getCoverage(windowId);
                if (window.cancelled_at !== null)
                    throw new TaskBoardError('This coverage window is already cancelled.', 409);
                const shift = window.shifts.find((s) => s.id === id);
                if (!shift) throw new TaskBoardError('Coverage shift not found.', 404);
                const stamp = now();
                const changed =
                    endShiftRow.run(stamp, stamp, id, windowId, stamp, stamp).changes === 1;
                if (changed) bumpRevision.run();
                return {
                    changed,
                    project_id: window.project_id,
                    lead_session_id: shift.lead_session_id,
                    wind_down_task_id: shift.wind_down_task_id,
                    reservation: toReservation(getCoverage(windowId)),
                };
            });
        },
        commitCoverageCancellation(
            windowId: string,
            expectedRevision: number,
            disabledIds: number[],
        ) {
            return write(() => {
                const window = getCoverage(windowId);
                if (window.cancelled_at !== null) return toReservation(window);
                if (window.revision !== expectedRevision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Refresh and try again.',
                        409,
                    );
                const stamp = now();
                for (const shiftId of disabledIds) disableShiftRow.run(stamp, shiftId, windowId);
                for (const shift of window.shifts) {
                    if (
                        shift.disabled_at === null &&
                        shift.ended_at === null &&
                        shift.starts_at <= stamp &&
                        stamp < shift.ends_at
                    ) {
                        endShiftRow.run(stamp, stamp, shift.id, windowId, stamp, stamp);
                    }
                }
                cancelWindowRow.run(stamp, windowId, expectedRevision);
                bumpRevision.run();
                return toReservation(getCoverage(windowId));
            });
        },
        leadCandidate,
        staleActiveLeads(excludeShiftId: number, currentStart: number) {
            return readStaleLeads.all(excludeShiftId, currentStart) as unknown as {
                shift_id: number;
                window_id: string;
                lead_session_id: string;
                wind_down_task_id: string | null;
                project_id: string;
            }[];
        },
        markStaleShiftWindDown(shiftId: number): boolean {
            return write(() => {
                const stamp = now();
                const changed = handoffStaleShift.run(stamp, stamp, shiftId).changes === 1;
                if (changed) bumpRevision.run();
                return changed;
            });
        },
        registerCoverageLead(shiftId: number, taskId: string, sessionId: string) {
            return write(() => {
                const stamp = now();
                const current = leadCandidate(shiftId, sessionId, stamp);
                if (current.lead_session_id === sessionId) return current.registered_at;
                if (current.native_task_id !== taskId || otherLeadShift.get(sessionId, sessionId))
                    throw new TaskBoardError(
                        'This chat cannot be registered as Lead for this shift.',
                        409,
                    );
                saveLead.run(sessionId, stamp, shiftId);
                bumpRevision.run();
                return stamp;
            });
        },
        saveWindDownTaskId(shiftId: number, taskId: string): boolean {
            return write(() => saveWindDownTask.run(taskId, shiftId).changes === 1);
        },
        completeWindDown(caller: string) {
            return write(() => {
                const row = readLeadBySession.get(caller) as
                    | {
                          shift_id: number;
                          window_id: string;
                          starts_at: number;
                          ends_at: number;
                          ended_at: number | null;
                          wind_down_task_id: string | null;
                          wind_down_completed_at: number | null;
                          project_id: string;
                          cancelled_at: number | null;
                      }
                    | undefined;
                if (!row)
                    throw new TaskBoardError('Only a registered Lead can complete wind-down.', 403);
                if (row.wind_down_completed_at !== null) {
                    throw new TaskBoardError(
                        'SHIFT_ENDED: Wind-down was already completed for this shift. Stop calling Cockpit.',
                        409,
                    );
                }
                const stamp = now();
                if (row.ended_at === null && row.cancelled_at === null && stamp < row.ends_at) {
                    throw new TaskBoardError('This shift has not entered wind-down yet.', 409);
                }
                markWindDownComplete.run(stamp, stamp, row.shift_id);
                bumpRevision.run();
                return {
                    shift_id: row.shift_id,
                    completed_at: stamp,
                    project_id: row.project_id,
                    wind_down_task_id: row.wind_down_task_id,
                };
            });
        },
        pendingForceStops(graceMs: number, settleMs: number) {
            const rows = readPendingForceStops.all() as unknown as {
                shift_id: number;
                lead_session_id: string;
                ends_at: number;
                wind_down_requested_at: number | null;
                wind_down_completed_at: number | null;
                project_id: string;
            }[];
            return rows.map((row) => ({
                ...row,
                due_at:
                    row.wind_down_completed_at !== null
                        ? row.wind_down_completed_at + settleMs
                        : (row.wind_down_requested_at ?? row.ends_at) + graceMs,
            }));
        },
        markSessionsStopped(shiftId: number) {
            return write(() => {
                const stamp = now();
                const changed = markStopped.run(stamp, stamp, stamp, shiftId).changes === 1;
                if (changed) bumpRevision.run();
                return changed;
            });
        },
        isCallerWindDownCompleted(caller: string): boolean {
            const row = callerCompletedShift.get({ caller });
            return row?.has_completed === 1 && row?.has_open === 0;
        },
        isKnownOnCallSession(sessionId: string): boolean {
            return Boolean(otherLeadShift.get(sessionId, sessionId));
        },
    };
}
