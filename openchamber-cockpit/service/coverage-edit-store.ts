import type { DatabaseSync } from 'node:sqlite';
import { planFutureLaunchers } from './coverage-edit-plan.ts';
import { coverageLauncherName, coverageShifts, planCoverage } from './coverage-plan.ts';
import {
    type CoverageReceipt,
    MAX_DAILY_SHIFTS,
    prepareCoverageOverlap,
    type SavedCoverageShift,
    type SavedCoverageWindow,
} from './coverage-store.ts';
import { CHATS_DESTINATION, LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

export interface SavedCoverageEditAction {
    id: number;
    kind: 'move' | 'arm' | 'disable';
    previous_shift_id: number | null;
    next_shift_id: number | null;
    attempted_at: number | null;
    confirmed_at: number | null;
    skipped_at: number | null;
}

export function prepareCoverageEdits(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
    readCoverage: (id: string) => SavedCoverageWindow & { shifts: SavedCoverageShift[] },
) {
    const draft = db.prepare(`
        SELECT revision, request_fields, mode, timezone, date_range, repeat, starts_on, starts_at_time, ends_on, ends_at_time
        FROM coverage_windows WHERE id = ? AND staged_at IS NOT NULL
    `);
    const actions = db.prepare(`
        SELECT id, kind, previous_shift_id, next_shift_id, attempted_at, confirmed_at, skipped_at
        FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ?
        ORDER BY (kind = 'disable') DESC, id
    `);
    const skipped = db.prepare(`
        SELECT 1 FROM coverage_edit_actions
        WHERE window_id = ? AND window_revision = ? AND skipped_at IS NOT NULL LIMIT 1
    `);
    const editShift = db.prepare('SELECT * FROM coverage_shifts WHERE id = ? AND window_id = ?');
    const overlap = prepareCoverageOverlap(db);
    const stageWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, staged_at, date_range, repeat
        ) VALUES (
            $id, $revision, $request_fields, $mode, $timezone, $starts_on, $starts_at_time,
            $ends_on, $ends_at_time, $starts_at, $ends_at, $project_id, $model, $prompt_digest, $staged_at, $date_range, $repeat
        )
    `);
    const stageShift = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, window_revision, occurrence, starts_at, ends_at, launcher_name,
            attempted_at, acknowledged, acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for
        ) VALUES (
            $id, $revision, $occurrence, $starts_at, $ends_at, $launcher_name,
            $attempted_at, $acknowledged, $acknowledged_task_id, $native_task_id, $next_run_at, $last_scheduled_for
        ) RETURNING id
    `);
    const stageAction = db.prepare(`
        INSERT INTO coverage_edit_actions (
            window_id, window_revision, kind, previous_shift_id, next_shift_id
        ) VALUES (?, ?, ?, ?, ?)
    `);
    const claimAction = db.prepare(`
        UPDATE coverage_edit_actions AS action SET attempted_at = ?
        WHERE id = ? AND window_id = ? AND window_revision = ?
            AND attempted_at IS NULL AND confirmed_at IS NULL
            AND EXISTS (SELECT 1 FROM coverage_windows AS window
                WHERE window.id = action.window_id AND window.revision = action.window_revision
                    AND window.staged_at IS NOT NULL)
            AND (previous_shift_id IS NULL OR EXISTS (
                SELECT 1 FROM coverage_shifts WHERE id = action.previous_shift_id AND starts_at > ?))
            AND (next_shift_id IS NULL OR EXISTS (
                SELECT 1 FROM coverage_shifts WHERE id = action.next_shift_id AND starts_at > ?))
            AND NOT EXISTS (
                SELECT 1 FROM coverage_edit_actions AS pending
                JOIN coverage_shifts AS original ON original.id = pending.previous_shift_id
                JOIN coverage_shifts AS proposed ON proposed.id = action.next_shift_id
                WHERE pending.window_id = action.window_id AND pending.window_revision = action.window_revision
                    AND pending.id <> action.id AND (pending.confirmed_at IS NULL OR pending.kept_original = 1)
                    AND original.starts_at < proposed.ends_at AND original.ends_at > proposed.starts_at
            )
        RETURNING next_shift_id
    `);
    const noteAttempt = db.prepare('UPDATE coverage_shifts SET attempted_at = ? WHERE id = ?');
    const rejectAttempt = db.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND acknowledged = 0 AND native_task_id IS NULL
    `);
    const releaseArm = db.prepare(`
        UPDATE coverage_edit_actions SET attempted_at = NULL WHERE id = ? AND confirmed_at IS NULL
    `);
    const skipArm = db.prepare(`
        UPDATE coverage_edit_actions SET skipped_at = ?, confirmed_at = ? WHERE id = ?
    `);
    const keepOriginal = db.prepare(`
        UPDATE coverage_edit_actions SET skipped_at = ?, confirmed_at = ?, kept_original = ?, disable_result = ?
        WHERE id = ?
    `);
    const readAction = db.prepare(`
        SELECT action.kind, action.attempted_at, action.confirmed_at, action.next_shift_id, action.disable_result,
            previous.native_task_id AS previous_task, previous.starts_at AS previous_start, next.starts_at,
            next.native_task_id, next.acknowledged_task_id, next.acknowledged
        FROM coverage_edit_actions AS action
        JOIN coverage_windows AS window ON window.id = action.window_id AND window.revision = action.window_revision
        LEFT JOIN coverage_shifts AS previous ON previous.id = action.previous_shift_id
        LEFT JOIN coverage_shifts AS next ON next.id = action.next_shift_id
        WHERE action.id = ? AND action.window_id = ? AND action.window_revision = ?
            AND window.staged_at IS NOT NULL
    `);
    const saveReceipt = db.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ? WHERE id = ?
    `);
    const confirmAction = db.prepare(`
        UPDATE coverage_edit_actions SET confirmed_at = max(?, coalesce(attempted_at, 0)) WHERE id = ?
    `);
    const confirmDisable = db.prepare(`
        UPDATE coverage_edit_actions
        SET confirmed_at = max(?, coalesce(attempted_at, 0)), disable_result = ? WHERE id = ?
    `);
    const recordRemoved = db.prepare(`
        UPDATE coverage_shifts AS shift
        SET disabled_at = CASE WHEN action.disable_result = 'disabled' THEN action.confirmed_at END,
            missed_at = CASE WHEN action.disable_result = 'missed' THEN max(shift.starts_at, action.confirmed_at) END
        FROM coverage_edit_actions AS action
        WHERE action.window_id = ? AND action.window_revision = ?
            AND action.previous_shift_id = shift.id AND action.disable_result IS NOT NULL
    `);
    const outstanding = db.prepare(`
        SELECT 1 FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ? AND confirmed_at IS NULL LIMIT 1
    `);
    const retainedActive = db.prepare(`
        SELECT shift.id, shift.starts_at, shift.ends_at, shift.effective_ends_at, shift.attempted_at, shift.native_task_id
        FROM coverage_retained_shifts AS history JOIN coverage_shifts AS shift ON shift.id = history.shift_id
        WHERE history.window_id = ? AND history.window_revision = ? AND shift.effective_ends_at > ?
    `);
    const retainStarted = db.prepare(`
        INSERT INTO coverage_retained_shifts (window_id, window_revision, shift_id)
        SELECT membership.window_id, ?, shift.id
        FROM coverage_revision_shifts AS membership JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.attempted_at IS NOT NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_edit_actions
                WHERE window_id = membership.window_id AND window_revision = ?
                    AND previous_shift_id = shift.id AND kept_original = 0
            )
    `);
    const dropStartedCopies = db.prepare(`
        DELETE FROM coverage_shifts AS copy WHERE window_id = ? AND window_revision = ?
            AND EXISTS (
                SELECT 1 FROM coverage_retained_shifts AS history
                JOIN coverage_shifts AS shift ON shift.id = history.shift_id
                WHERE history.window_id = copy.window_id AND history.window_revision = copy.window_revision
                    AND shift.native_task_id = copy.native_task_id AND shift.starts_at = copy.starts_at
            )
    `);
    const retainedOverlap = db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS original ON original.id = membership.shift_id
        JOIN coverage_revision_shifts AS other ON other.window_id = membership.window_id
            AND other.window_revision = membership.window_revision AND other.shift_id > membership.shift_id
        JOIN coverage_shifts AS proposed ON proposed.id = other.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND original.native_task_id IS NOT NULL AND proposed.native_task_id IS NOT NULL
            AND original.disabled_at IS NULL AND original.missed_at IS NULL
            AND proposed.disabled_at IS NULL AND proposed.missed_at IS NULL
            AND original.starts_at < proposed.effective_ends_at AND original.effective_ends_at > proposed.starts_at
        LIMIT 1
    `);
    const stageKeptOriginals = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, window_revision, occurrence, starts_at, ends_at, launcher_name, attempted_at,
            acknowledged, acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            retained_mode, retained_timezone
        )
        SELECT action.window_id, action.window_revision,
            row_number() OVER (ORDER BY shift.starts_at, shift.id) + coalesce((
                SELECT max(occurrence) FROM coverage_shifts
                WHERE window_id = action.window_id AND window_revision = action.window_revision
            ), 0),
            shift.starts_at, shift.ends_at, shift.launcher_name, shift.attempted_at,
            shift.acknowledged, shift.acknowledged_task_id, shift.native_task_id,
            shift.next_run_at, shift.last_scheduled_for,
            coalesce(shift.retained_mode, source.mode), coalesce(shift.retained_timezone, source.timezone)
        FROM coverage_edit_actions AS action
        JOIN coverage_shifts AS shift ON shift.id = action.previous_shift_id
        JOIN coverage_windows AS source ON source.id = shift.window_id AND source.revision = shift.window_revision
        WHERE action.window_id = ? AND action.window_revision = ?
            AND action.kept_original = 1 AND shift.starts_at > ?
    `);
    const supersede = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ? WHERE id = ? AND revision = ?
    `);
    const publish = db.prepare(`
        UPDATE coverage_windows SET staged_at = NULL WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
    const latest = db.prepare(
        'SELECT max(revision) AS revision FROM coverage_windows WHERE id = ?',
    );
    const writtenAction = db.prepare(`
        SELECT 1 FROM coverage_edit_actions
        WHERE window_id = ? AND window_revision = ? AND (
            attempted_at IS NOT NULL OR (confirmed_at IS NOT NULL AND skipped_at IS NULL)
        ) LIMIT 1
    `);
    const discard = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ?, staged_at = NULL
        WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
    const bumpRevision = db.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );

    return {
        coverageEditHadSkipped(id: string, revision: number) {
            return Boolean(skipped.get(id, revision));
        },
        getCoverageEdit(id: string) {
            const row = draft.get(id);
            if (!row) return null;
            const { request_fields: _request, date_range, repeat, ...window } = row;
            return {
                id,
                ...(window as unknown as Pick<
                    SavedCoverageWindow,
                    | 'revision'
                    | 'mode'
                    | 'timezone'
                    | 'starts_on'
                    | 'starts_at_time'
                    | 'ends_on'
                    | 'ends_at_time'
                >),
                date_range: Boolean(date_range),
                repeat: Boolean(repeat),
                actions: actions.all(id, row.revision) as unknown as SavedCoverageEditAction[],
            };
        },
        getCoverageEditShift(id: string, shiftId: number) {
            const row = editShift.get(shiftId, id);
            if (!row) throw new TaskBoardError('The edit shift was not found.', 404);
            return row as unknown as SavedCoverageShift;
        },
        claimCoverageEditAction(id: string, revision: number, actionId: number) {
            return write(() => {
                const stamp = now();
                const cutoff = stamp + LAUNCHER_LEAD_TIME_MS;
                const claimed = claimAction.get(stamp, actionId, id, revision, cutoff, cutoff);
                if (!claimed) return false;
                if (claimed.next_shift_id !== null) noteAttempt.run(stamp, claimed.next_shift_id);
                bumpRevision.run();
                return true;
            });
        },
        rejectCoverageEditArm(id: string, revision: number, actionId: number) {
            return write(() => {
                const action = readAction.get(actionId, id, revision);
                if (
                    action?.kind !== 'arm' ||
                    action.attempted_at === null ||
                    action.confirmed_at !== null ||
                    action.next_shift_id === null
                )
                    return false;
                if (!rejectAttempt.run(now(), action.next_shift_id).changes) return false;
                releaseArm.run(actionId);
                bumpRevision.run();
                return true;
            });
        },
        skipExpiredCoverageEditArm(id: string, revision: number, actionId: number) {
            return write(() => {
                const action = readAction.get(actionId, id, revision);
                const stamp = now();
                if (
                    action?.kind !== 'arm' ||
                    action.attempted_at !== null ||
                    action.confirmed_at !== null ||
                    typeof action.starts_at !== 'number' ||
                    action.starts_at > stamp
                )
                    return false;
                skipArm.run(stamp, stamp, actionId);
                bumpRevision.run();
                return true;
            });
        },
        keepUnsentCoverageEditOriginal(
            id: string,
            revision: number,
            actionId: number,
            taskId: string,
            result: 'retained' | 'disabled' | 'missed',
        ) {
            return write(() => {
                const action = readAction.get(actionId, id, revision);
                const stamp = now();
                if (
                    !action ||
                    action.previous_task !== taskId ||
                    action.attempted_at !== null ||
                    action.confirmed_at !== null
                )
                    throw new TaskBoardError(
                        'The original launcher does not match the unsent edit.',
                        409,
                    );
                const elapsed =
                    (typeof action.previous_start === 'number' && action.previous_start <= stamp) ||
                    (typeof action.starts_at === 'number' && action.starts_at <= stamp);
                if (!elapsed) return false;
                keepOriginal.run(
                    stamp,
                    stamp,
                    Number(result === 'retained'),
                    result === 'retained' ? null : result,
                    actionId,
                );
                bumpRevision.run();
                return true;
            });
        },
        discardCoverageEdit(id: string, revision: number) {
            return write(() => {
                const pending = draft.get(id);
                if (!pending) return false;
                if (pending.revision !== revision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest edit.',
                        409,
                    );
                if (writtenAction.get(id, revision))
                    throw new TaskBoardError(
                        'This edit has native changes that still need confirmation.',
                        409,
                    );
                discard.run(now(), id, revision);
                bumpRevision.run();
                return true;
            });
        },
        confirmCoverageEditLauncher(
            id: string,
            revision: number,
            actionId: number,
            { taskId, nextRunAt, lastScheduledFor = null }: CoverageReceipt,
        ) {
            return write(() => {
                const saved = readAction.get(actionId, id, revision);
                if (
                    !saved ||
                    saved.next_shift_id === null ||
                    saved.attempted_at === null ||
                    !taskId ||
                    (nextRunAt !== null && lastScheduledFor !== null) ||
                    (nextRunAt ?? lastScheduledFor) !== saved.starts_at ||
                    (saved.kind === 'move' && saved.previous_task !== taskId) ||
                    (saved.acknowledged === 1 && saved.acknowledged_task_id !== taskId) ||
                    (saved.native_task_id !== null && saved.native_task_id !== taskId)
                )
                    throw new TaskBoardError(
                        'The native receipt does not match the pending edit.',
                        409,
                    );
                if (saved.confirmed_at !== null) return false;
                saveReceipt.run(taskId, nextRunAt, lastScheduledFor, saved.next_shift_id);
                confirmAction.run(now(), actionId);
                bumpRevision.run();
                return true;
            });
        },
        confirmCoverageEditDisable(
            id: string,
            revision: number,
            actionId: number,
            taskId: string,
            result: 'disabled' | 'missed',
        ) {
            return write(() => {
                const saved = readAction.get(actionId, id, revision);
                if (
                    saved?.kind !== 'disable' ||
                    saved.previous_task !== taskId ||
                    (saved.disable_result !== null && saved.disable_result !== result)
                )
                    throw new TaskBoardError(
                        'The native disable does not match the pending edit.',
                        409,
                    );
                if (saved.confirmed_at !== null) return false;
                confirmDisable.run(now(), result, actionId);
                bumpRevision.run();
                return true;
            });
        },
        reserveCoverageEdit(id: string, expectedRevision: unknown, input: Record<string, unknown>) {
            if (
                typeof expectedRevision !== 'number' ||
                !Number.isSafeInteger(expectedRevision) ||
                expectedRevision < 1
            )
                throw new TaskBoardError('A coverage revision is required.');
            if (input.starts_now === true)
                throw new TaskBoardError('Choose a scheduled start when editing coverage.');
            const requestFields = JSON.stringify([
                input.mode,
                input.timezone,
                input.starts_on,
                input.starts_at_time,
                input.ends_on,
                input.ends_at_time,
                input.starts_now ?? false,
                input.repeat ?? false,
            ]);
            return write(() => {
                const saved = readCoverage(id);
                const time = now();
                if (saved.revision !== expectedRevision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest window.',
                        409,
                    );
                const pending = draft.get(id);
                if (pending) {
                    const dateRange =
                        input.date_range === true || pending.starts_on !== pending.ends_on;
                    if (
                        pending.request_fields === requestFields &&
                        Boolean(pending.date_range) === dateRange
                    )
                        return pending.revision as number;
                    throw new TaskBoardError(
                        'Check the pending edit before changing these settings.',
                        409,
                    );
                }
                const { project_id, model, prompt_digest } = saved;
                if (
                    project_id !== CHATS_DESTINATION ||
                    saved.cancellation_requested_at !== null ||
                    saved.effective_ends_at <= time
                )
                    throw new TaskBoardError('This coverage window is no longer editable.', 409);
                const preserveMonthlyAnchor = saved.repeat && input.starts_on === saved.starts_on;
                const { first_shift: _first, ...updated } = planCoverage(
                    input,
                    time,
                    preserveMonthlyAnchor,
                );
                const history = retainedActive.all(
                    id,
                    expectedRevision,
                    time,
                ) as unknown as SavedCoverageShift[];
                const existing = [...saved.shifts, ...history];
                const requested = [];
                for (const shift of coverageShifts(updated)) {
                    if (shift.starts_at <= time) {
                        // A past anchor can keep the repeat dates, but it cannot schedule a launch.
                        if (
                            shift.ends_at > time &&
                            !existing.some(
                                (prior) =>
                                    prior.starts_at <= time && prior.ends_at >= shift.ends_at,
                            )
                        )
                            throw new TaskBoardError(
                                'A shift that has already started cannot be added or extended. Choose a future start.',
                            );
                        continue;
                    }
                    if (requested.length === MAX_DAILY_SHIFTS)
                        throw new TaskBoardError(
                            'Reserve at most 366 daily coverage shifts at a time.',
                        );
                    requested.push(shift);
                }
                if (overlap(id, project_id, updated, time))
                    throw new TaskBoardError(
                        'A coverage window is already reserved for this time.',
                        409,
                    );
                const plan = planFutureLaunchers(existing, requested, time);
                const revision = (latest.get(id)?.revision as number) + 1;
                stageWindow.run({
                    ...updated,
                    date_range: Number(updated.date_range),
                    repeat: Number(updated.repeat),
                    id,
                    revision,
                    request_fields: requestFields,
                    project_id,
                    model,
                    prompt_digest,
                    staged_at: time,
                });
                for (const [index, { shift, prior, action }] of plan.shifts.entries()) {
                    const occurrence = index + 1;
                    const receipt = action === 'keep' ? prior : undefined;
                    const next = stageShift.get({
                        ...shift,
                        id,
                        revision,
                        occurrence,
                        launcher_name:
                            (action === 'arm' ? undefined : prior?.launcher_name) ??
                            coverageLauncherName(id, revision, occurrence),
                        attempted_at: receipt?.attempted_at ?? null,
                        acknowledged: receipt?.acknowledged ?? 0,
                        acknowledged_task_id: receipt?.acknowledged_task_id ?? null,
                        native_task_id: receipt?.native_task_id ?? null,
                        next_run_at: receipt?.next_run_at ?? null,
                        last_scheduled_for: receipt?.last_scheduled_for ?? null,
                    });
                    if (action !== 'keep')
                        stageAction.run(
                            id,
                            revision,
                            action,
                            action === 'move' ? prior.id : null,
                            next?.id ?? null,
                        );
                }
                for (const shift of plan.disable)
                    stageAction.run(id, revision, 'disable', shift.id, null);
                bumpRevision.run();
                return revision;
            });
        },
        publishCoverageEdit(id: string, revision: number) {
            return write(() => {
                const saved = readCoverage(id);
                if (saved.revision === revision) return false;
                if (draft.get(id)?.revision !== revision || saved.revision >= revision)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest edit.',
                        409,
                    );
                if (outstanding.get(id, revision))
                    throw new TaskBoardError(
                        'Some native edit actions are still unconfirmed.',
                        409,
                    );
                const stamp = now();
                retainStarted.run(revision, id, saved.revision, stamp, revision);
                dropStartedCopies.run(id, revision);
                stageKeptOriginals.run(id, revision, stamp);
                if (retainedOverlap.get(id, revision))
                    throw new TaskBoardError('The edit would overlap a retained shift.', 409);
                recordRemoved.run(id, revision);
                supersede.run(stamp, id, saved.revision);
                publish.run(id, revision);
                bumpRevision.run();
                return true;
            });
        },
    };
}
