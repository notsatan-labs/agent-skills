import type { DatabaseSync } from 'node:sqlite';
import type { CoverageDisplay, CoverageDisplayWindow, PreviousCoverage } from '../contracts.ts';
import {
    type CoveragePlan,
    type CoverageWindows,
    coverageLauncherName,
    coverageShifts,
    coverageWindows,
    planCoverage,
} from './coverage-plan.ts';
import { CHATS_DESTINATION } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

// Every daily occurrence is a native task and is returned with its reservation state.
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
    effective_ends_at?: number;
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

export function prepareCoverageOverlap(database: DatabaseSync) {
    const candidates = database.prepare(`
        SELECT timezone, repeat, starts_on, ends_on, starts_at_time, ends_at_time, starts_at, ends_at,
            EXISTS (SELECT 1 FROM coverage_revision_shifts AS membership
                JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                    AND shift.starts_at < $ends AND shift.ends_at > $starts
                    AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
            ) AS attempted_overlap
        FROM coverage_windows AS window
        WHERE id <> $id AND cancelled_at IS NULL AND superseded_at IS NULL
            AND ((starts_at < $ends AND ends_at > $starts) OR attempted_overlap)
            AND (project_id = $project OR EXISTS (
                SELECT 1 FROM coverage_revision_shifts AS membership
                JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                    AND shift.attempted_at IS NOT NULL
            ))
    `);
    return (id: string, project: string, plan: CoverageWindows, after = plan.starts_at) => {
        for (const { starts_at, ends_at: ends } of coverageWindows(plan)) {
            if (ends <= after) continue;
            const starts = Math.max(starts_at, after);
            for (const row of candidates.all({ id, project, starts, ends })) {
                if (row.attempted_overlap || !row.repeat) return true;
                const saved = row as unknown as Omit<CoverageWindows, 'repeat'>;
                for (const window of coverageWindows({ ...saved, repeat: true })) {
                    if (window.starts_at < ends && window.ends_at > starts) return true;
                }
            }
        }
        return false;
    };
}

export function prepareCoverageStore(
    database: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const readWindow = database.prepare(`
        SELECT id, revision, mode, timezone, date_range, repeat, starts_on, starts_at_time, ends_on, ends_at_time,
            starts_at, ends_at, project_id, model, prompt_digest, request_fields,
            cancellation_requested_at, cancelled_at, effective_ends_at
        FROM coverage_effective_windows WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
    const readShifts = database.prepare(`
        SELECT id, occurrence, starts_at, ends_at, effective_ends_at, attempted_at, rejected_at, acknowledged,
            acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            disable_attempted_at, disabled_at, missed_at, launcher_name
        FROM coverage_shifts AS shift WHERE window_id = ? AND window_revision = ?
            AND NOT EXISTS (SELECT 1 FROM coverage_edit_actions
                WHERE next_shift_id = shift.id AND skipped_at IS NOT NULL)
        ORDER BY starts_at, occurrence
    `);
    const displayWindow = database.prepare(`
        WITH candidates AS (
            SELECT window.id, window.revision, window.mode, window.timezone, window.repeat,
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
        SELECT id, revision, mode, timezone, repeat, starts_at, ends_at FROM candidates
        ORDER BY active DESC, CASE WHEN NOT active THEN next_start END NULLS LAST, starts_at, revision DESC
        LIMIT 1
    `);
    const displayShifts = database.prepare(`
        SELECT shift.starts_at, shift.effective_ends_at AS ends_at, shift.ends_at AS planned_ends_at,
            coalesce(shift.retained_mode, original.mode) AS mode,
            coalesce(shift.retained_timezone, original.timezone) AS timezone
        FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE membership.window_id = ? AND membership.window_revision = ? AND shift.native_task_id IS NOT NULL
            AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
        ORDER BY shift.starts_at
    `);
    const pendingWindow = database.prepare(`
        SELECT id FROM coverage_windows AS window WHERE ends_at > ? AND cancellation_requested_at IS NULL
            AND staged_at IS NULL AND superseded_at IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
            )
            AND EXISTS (
                SELECT 1 FROM coverage_shifts AS shift
                WHERE window_id = window.id AND window_revision = window.revision
                    AND native_task_id IS NULL
                    AND (attempted_at IS NOT NULL OR (? AND window.project_id = ? AND starts_at > ?))
                    AND NOT EXISTS (SELECT 1 FROM coverage_edit_actions
                        WHERE next_shift_id = shift.id AND skipped_at IS NOT NULL)
            )
        ORDER BY starts_at, revision DESC LIMIT 1
    `);
    const pendingCancellation = database.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE cancellation_requested_at IS NOT NULL AND cancelled_at IS NULL
        ORDER BY cancellation_requested_at, starts_at, id
    `);
    const previousCoverage = database.prepare(`
        SELECT mode, timezone, date_range, repeat, starts_on, starts_at_time, ends_on, ends_at_time, starts_at
        FROM coverage_windows AS window
        WHERE staged_at IS NULL AND superseded_at IS NULL AND EXISTS (
            SELECT 1 FROM coverage_revision_shifts AS membership
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                AND shift.native_task_id IS NOT NULL
        )
        ORDER BY created_at DESC, rowid DESC LIMIT 1
    `);
    const pendingEdits = database.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE staged_at IS NOT NULL ORDER BY staged_at, id
    `);
    const overlap = prepareCoverageOverlap(database);
    const insertWindow = database.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, date_range, repeat
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertShift = database.prepare(`
        INSERT INTO coverage_shifts (window_id, window_revision, occurrence, starts_at, ends_at, launcher_name)
        VALUES (?, 1, ?, ?, ?, ?)
    `);
    const markAttempted = database.prepare(`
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
    const markRejected = database.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0 AND native_task_id IS NULL
    `);
    const saveAcknowledgment = database.prepare(`
        UPDATE coverage_shifts SET acknowledged = 1, acknowledged_task_id = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0
            AND (native_task_id IS NULL OR native_task_id = ?)
    `);
    const markConfirmed = database.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ?
        WHERE id = ? AND starts_at = ? AND attempted_at IS NOT NULL AND native_task_id IS NULL
            AND (acknowledged = 0 OR acknowledged_task_id = ?)
    `);
    const readReceipt = database.prepare(
        'SELECT native_task_id, next_run_at, last_scheduled_for FROM coverage_shifts WHERE id = ?',
    );
    const bumpRevision = database.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );
    const readRevision = database.prepare('SELECT coverage_revision FROM app_state WHERE id = 1');

    function getCoverage(id: string) {
        const row = readWindow.get(id);
        if (!row) throw new TaskBoardError('Coverage window not found.', 404);
        const { request_fields: _request, date_range, repeat, ...window } = row;
        const shifts = readShifts.all(id, window.revision) as unknown as SavedCoverageShift[];
        return {
            ...(window as unknown as SavedCoverageWindow),
            date_range: Boolean(date_range),
            repeat: Boolean(repeat),
            shifts,
        };
    }

    return {
        getCoverage,
        pendingCoverage(allowWrites: boolean) {
            const time = now();
            const pending = pendingWindow.get(time, Number(allowWrites), CHATS_DESTINATION, time);
            const previous = previousCoverage.get() as
                | (Omit<PreviousCoverage, 'date_range' | 'repeat'> & {
                      date_range: 0 | 1;
                      repeat: 0 | 1;
                  })
                | undefined;
            return {
                window: pending ? getCoverage(pending.id as string) : null,
                previous: previous
                    ? {
                          ...previous,
                          date_range: Boolean(previous.date_range),
                          repeat: Boolean(previous.repeat),
                      }
                    : null,
                cancellations: pendingCancellation.all(),
                edits: pendingEdits.all(),
            };
        },
        coverageDisplay(): CoverageDisplay {
            const revision = readRevision.get()?.coverage_revision as number;
            const saved = displayWindow.get({ now: now() });
            if (!saved) return { revision, window: null };
            const { revision: windowRevision, repeat, ...window } = saved;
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
                window: {
                    ...(window as unknown as Omit<CoverageDisplayWindow, 'shifts'>),
                    repeat: Boolean(repeat),
                    shifts,
                },
            };
        },
        reserveCoverage(id: string, input: Record<string, unknown>, target: LauncherTarget) {
            if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
                throw new TaskBoardError('A valid coverage reservation ID is required.');
            const requestFields = JSON.stringify([
                input.mode,
                input.timezone,
                input.ends_on,
                input.ends_at_time,
                input.starts_now ?? false,
                ...(input.starts_now === true ? [] : [input.starts_on, input.starts_at_time]),
                target.projectId,
                target.model,
                target.promptDigest,
            ]);
            return write(() => {
                const priorWindow = readWindow.get(id);
                if (priorWindow) {
                    const dateRange =
                        input.date_range === true || priorWindow.starts_on !== priorWindow.ends_on;
                    if (
                        priorWindow.request_fields !== requestFields ||
                        Boolean(priorWindow.date_range) !== dateRange ||
                        Boolean(priorWindow.repeat) !== (input.repeat ?? false)
                    )
                        throw new TaskBoardError(
                            'This coverage reservation already has different settings.',
                            409,
                        );
                    return getCoverage(id);
                }
                const window = planCoverage(input, now());
                if (overlap(id, target.projectId, window))
                    throw new TaskBoardError(
                        'A coverage window is already reserved for this time.',
                        409,
                    );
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
                    Number(window.repeat),
                );
                let occurrence = 0;
                for (const shift of coverageShifts(window)) {
                    if (occurrence === MAX_DAILY_SHIFTS)
                        throw new TaskBoardError(
                            'Reserve at most 366 daily coverage shifts at a time.',
                        );
                    occurrence++;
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
    };
}
