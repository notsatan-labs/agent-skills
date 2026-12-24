import type { DatabaseSync } from 'node:sqlite';
import { coverageLauncherName, planCoverage } from './coverage-plan.ts';
import {
    type CoverageReceipt,
    collectCoverageShifts,
    prepareCoverageOverlap,
    requirePositiveInt,
    type SavedCoverageShift,
    type SavedCoverageWindow,
    serializeCoverageFields,
} from './coverage-store.ts';
import { CHATS_DESTINATION, LAUNCHER_LEAD_TIME_MS } from './desktop-control.ts';
import { TaskBoardError } from './task-board-error.ts';

interface ShiftTime {
    starts_at: number;
    ends_at: number;
}

interface SavedLauncher extends ShiftTime {
    effective_ends_at: number;
    attempted_at: number | null;
    native_task_id: string | null;
}

interface SavedCoverageEditAction {
    id: number;
    kind: 'move' | 'arm' | 'disable';
    previous_shift_id: number | null;
    next_shift_id: number | null;
    attempted_at: number | null;
    confirmed_at: number | null;
}

export function planFutureLaunchers<Saved extends SavedLauncher>(
    stored: readonly Saved[],
    requested: readonly ShiftTime[],
    now: number,
) {
    if (requested.some(({ starts_at }) => starts_at <= now))
        throw new TaskBoardError('Edited launch times must be in the future.');
    const active = stored.find(
        ({ starts_at, effective_ends_at, attempted_at }) =>
            attempted_at !== null && starts_at <= now && now < effective_ends_at,
    );
    if (active && requested.some(({ starts_at }) => starts_at < active.effective_ends_at))
        throw new TaskBoardError('New shifts must start after the current shift ends.', 409);
    if (
        stored.some(
            ({ attempted_at, native_task_id }) => attempted_at !== null && native_task_id === null,
        )
    )
        throw new TaskBoardError('Check unconfirmed launchers before editing coverage.', 409);

    const future = stored.filter(({ starts_at }) => starts_at > now);
    const existing = new Map(future.map((shift) => [shift.starts_at, shift]));
    const requestedStarts = new Set(requested.map(({ starts_at }) => starts_at));
    const movable = future
        .filter(
            ({ starts_at, native_task_id }) =>
                native_task_id !== null && !requestedStarts.has(starts_at),
        )
        .sort((a, b) => a.starts_at - b.starts_at);
    if (movable.some(({ starts_at }) => starts_at <= now + LAUNCHER_LEAD_TIME_MS))
        throw new TaskBoardError('An upcoming launcher is too close to its start to change.', 409);

    const shifts = [...requested]
        .sort((a, b) => a.starts_at - b.starts_at)
        .map((shift) => {
            const same = existing.get(shift.starts_at);
            if (same?.native_task_id) {
                if (
                    requested.some(
                        ({ starts_at }) => same.starts_at < starts_at && starts_at < same.ends_at,
                    )
                )
                    throw new TaskBoardError(
                        'A retained launcher could overlap another proposed shift.',
                        409,
                    );
                return { shift, prior: same, action: 'keep' as const };
            }
            if (shift.starts_at <= now + LAUNCHER_LEAD_TIME_MS)
                throw new TaskBoardError('Choose a new launch time more than 15 seconds away.');
            const prior = movable.shift();
            return prior
                ? { shift, prior, action: 'move' as const }
                : { shift, prior: same, action: 'arm' as const };
        });
    return { shifts, disable: movable };
}

export function prepareCoverageEdits(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
    readCoverage: (id: string) => SavedCoverageWindow & { shifts: SavedCoverageShift[] },
) {
    const draft = db.prepare(`
        SELECT revision, request_fields, mode, timezone, date_range, starts_on, starts_at_time, ends_on, ends_at_time
        FROM coverage_windows WHERE id = ? AND staged_at IS NOT NULL
    `);
    const actions = db.prepare(`
        SELECT id, kind, previous_shift_id, next_shift_id, attempted_at, confirmed_at
        FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ?
        ORDER BY (kind = 'disable') DESC, id
    `);
    const editShift = db.prepare('SELECT * FROM coverage_shifts WHERE id = ? AND window_id = ?');
    const overlap = prepareCoverageOverlap(db);
    const stageWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, staged_at, date_range
        ) VALUES (
            $id, $revision, $request_fields, $mode, $timezone, $starts_on, $starts_at_time,
            $ends_on, $ends_at_time, $starts_at, $ends_at, $project_id, $model, $prompt_digest, $staged_at, $date_range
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
                    AND pending.id <> action.id AND pending.confirmed_at IS NULL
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
    const readAction = db.prepare(`
        SELECT action.kind, action.attempted_at, action.confirmed_at, action.next_shift_id, action.disable_result,
            previous.native_task_id AS previous_task, next.starts_at,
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
                    AND previous_shift_id = shift.id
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
        WHERE window_id = ? AND window_revision = ? AND (attempted_at IS NOT NULL OR confirmed_at IS NOT NULL)
        LIMIT 1
    `);
    const discard = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ?, staged_at = NULL
        WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
    const bumpRevision = db.prepare(
        'UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1',
    );

    return {
        getCoverageEdit(id: string) {
            const row = draft.get(id);
            if (!row) return null;
            const { request_fields: _request, date_range, ...window } = row;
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
            const expected = requirePositiveInt(
                expectedRevision,
                'A coverage revision is required.',
            );
            if (input.starts_now === true)
                throw new TaskBoardError('Choose a scheduled start when editing coverage.');
            const requestFields = serializeCoverageFields(input);
            return write(() => {
                const saved = readCoverage(id);
                const time = now();
                if (saved.revision !== expected)
                    throw new TaskBoardError(
                        'Coverage settings changed. Check the latest window.',
                        409,
                    );
                const pending = draft.get(id);
                if (pending) {
                    if (pending.request_fields === requestFields) return pending.revision as number;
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
                const { first_shift: _first, ...updated } = planCoverage(input, time);
                if (overlap.get({ id, ends: updated.ends_at, starts: updated.starts_at }))
                    throw new TaskBoardError(
                        'A coverage window is already reserved for this time.',
                        409,
                    );
                const requested = collectCoverageShifts(updated);
                const history = retainedActive.all(
                    id,
                    expected,
                    time,
                ) as unknown as SavedCoverageShift[];
                const plan = planFutureLaunchers([...saved.shifts, ...history], requested, time);
                const revision = (latest.get(id)?.revision as number) + 1;
                stageWindow.run({
                    ...updated,
                    date_range: Number(updated.date_range),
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
                            action === 'arm'
                                ? coverageLauncherName(id, revision, occurrence)
                                : prior.launcher_name,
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
