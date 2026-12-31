import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { FleetSnapshot, WorkerAutomation, WorkerCard } from '../contracts.ts';
import { requirePositiveInt } from './coverage-store.ts';
import { isSessionId, TaskBoardError } from './task-board-error.ts';

interface WorkerRecord extends Omit<WorkerCard, 'automations'> {
    shift_id: number;
    lead_session_id: string;
    project_id: string;
    schedule_id: string | null;
    hidden_at: number | null;
}

export interface AgentWorkerCard {
    worker_id: number;
    worker_session_id: string;
    title: string;
    summary: string;
    status: WorkerCard['status'];
    schedule_id: string | null;
    reported_at: number | null;
    automations: WorkerAutomation[];
}

interface FleetState {
    cards_shift_id: number | null;
    fleet_revision: number;
    starts_at: number | null;
    timezone: string | null;
}

const fleetId = (value: unknown) =>
    requirePositiveInt(value, 'A valid shift or worker ID is required.');

const SHIFT_ENDED_ERROR =
    'SHIFT_ENDED: This On-Call shift has ended. Shut down your workers and jobs and stop calling Cockpit.';

function workerText(value: unknown, minimum: number, maximum: number) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (
        typeof value !== 'string' ||
        text.length < minimum ||
        text.length > maximum ||
        text.includes('\0')
    )
        throw new TaskBoardError(`Enter text between ${minimum} and ${maximum} characters.`);
    return text;
}

function automationKey(value: unknown) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(value))
        throw new TaskBoardError('A valid automation ID is required.');
    return value;
}

function scheduleIdValue(value: unknown, allowNull: boolean): string | null {
    if (allowNull && value === null) return null;
    if (typeof value !== 'string' || !/^[!-~]{1,120}$/.test(value))
        throw new TaskBoardError('A valid schedule ID is required.');
    return value;
}

export function prepareCoverageFleet(
    db: DatabaseSync,
    write: <T>(operation: () => T) => T,
    now: () => number,
) {
    const stack = db.prepare(`
        SELECT cards_shift_id, fleet_revision, shift.starts_at, shift.timezone
        FROM app_state LEFT JOIN coverage_shifts AS shift ON shift.id = cards_shift_id
        WHERE app_state.id = 1
    `);
    const active = db.prepare(`
        SELECT shift.id FROM coverage_shifts AS shift
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE shift.starts_at <= $now AND shift.effective_ends_at > $now
            AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
            AND window.cancelled_at IS NULL
        ORDER BY shift.starts_at DESC LIMIT 1
    `);
    const shift = db.prepare(
        'SELECT lead_session_id, cards_reset_at, wind_down_completed_at FROM coverage_shifts WHERE id = ?',
    );
    const callerLatestShift = db.prepare(`
        SELECT id FROM (
            SELECT id, wind_down_completed_at, starts_at FROM coverage_shifts WHERE lead_session_id = $caller
            UNION ALL
            SELECT shift.id, shift.wind_down_completed_at, shift.starts_at
            FROM fleet_runs AS worker
            JOIN coverage_shifts AS shift ON shift.id = worker.shift_id
            WHERE worker.worker_session_id = $caller AND worker.hidden_at IS NULL
        )
        ORDER BY (wind_down_completed_at IS NULL) DESC, starts_at DESC, id DESC
        LIMIT 1
    `);
    const markReset = db.prepare(
        'UPDATE coverage_shifts SET cards_reset_at = ? WHERE id = ? AND cards_reset_at IS NULL',
    );
    const selectStack = db.prepare(
        'UPDATE app_state SET cards_shift_id = ?, fleet_revision = fleet_revision + 1 WHERE id = 1',
    );
    const currentWorkers = db.prepare(`
        SELECT id, worker_session_id, title, summary, status, reported_at
        FROM fleet_runs WHERE shift_id = ? AND hidden_at IS NULL ORDER BY id
    `);
    const currentAgentWorkers = db.prepare(`
        SELECT id AS worker_id, worker_session_id, title, summary, status, schedule_id, reported_at
        FROM fleet_runs WHERE shift_id = ? AND hidden_at IS NULL ORDER BY id
    `);
    const findWorker = db.prepare(
        'SELECT id, hidden_at, schedule_id FROM fleet_runs WHERE shift_id = ? AND worker_session_id = ?',
    );
    const insertWorker = db.prepare(
        'INSERT INTO fleet_runs (shift_id, worker_session_id, title, schedule_id) VALUES (?, ?, ?, ?) RETURNING id',
    );
    const getWorker = db.prepare(`
        SELECT worker.*, shift.lead_session_id, window.project_id
        FROM fleet_runs AS worker
        JOIN coverage_shifts AS shift ON shift.id = worker.shift_id
        JOIN coverage_windows AS window ON window.id = shift.window_id
        WHERE worker.id = ?
    `);
    const update = db.prepare(
        'UPDATE fleet_runs SET title = ?, summary = ?, status = ?, schedule_id = ?, reported_at = ? WHERE id = ?',
    );
    const updateScheduleId = db.prepare('UPDATE fleet_runs SET schedule_id = ? WHERE id = ?');
    const hide = db.prepare(
        "UPDATE fleet_runs SET hidden_at = ?, status = 'finished', schedule_id = NULL WHERE id = ?",
    );
    const bump = db.prepare(
        'UPDATE app_state SET fleet_revision = fleet_revision + 1 WHERE id = 1 AND cards_shift_id = ?',
    );
    const currentAutomations = db.prepare(`
        SELECT automation.worker_id, automation.automation_id, automation.label,
            automation.outcome, automation.detail, automation.last_run_at, automation.last_success_at
        FROM worker_automations AS automation
        JOIN fleet_runs AS worker ON worker.id = automation.worker_id
        WHERE worker.shift_id = ? AND worker.hidden_at IS NULL
        ORDER BY worker.id,
            (automation.outcome = 'failed') DESC,
            (automation.last_run_at IS NULL) ASC,
            automation.last_run_at DESC,
            automation.rowid ASC
    `);
    const findAutomation = db.prepare(
        'SELECT label, report_token FROM worker_automations WHERE worker_id = ? AND automation_id = ?',
    );
    const findAutomationByToken = db.prepare(`
        SELECT automation.worker_id, automation.automation_id, worker.shift_id, worker.hidden_at
        FROM worker_automations AS automation
        JOIN fleet_runs AS worker ON worker.id = automation.worker_id
        WHERE automation.report_token = ?
    `);
    const insertAutomation = db.prepare(
        'INSERT INTO worker_automations (worker_id, automation_id, label, report_token) VALUES (?, ?, ?, ?)',
    );
    const readShiftWorkers = db.prepare(
        'SELECT worker_session_id FROM fleet_runs WHERE shift_id = ? ORDER BY id',
    );
    const updateAutomation = db.prepare(`
        UPDATE worker_automations SET outcome = $outcome, detail = $detail,
            last_run_at = max(coalesce(last_run_at, $stamp), $stamp),
            last_success_at = CASE WHEN $outcome IN ('ok', 'updated')
                THEN max(coalesce(last_run_at, $stamp), $stamp) ELSE last_success_at END
        WHERE worker_id = $worker AND automation_id = $key
    `);

    function activeShift(stamp: number) {
        return active.get({ now: stamp })?.id as number | undefined;
    }

    function requireActiveShift(id: number, stamp = now()) {
        if (id !== activeShift(stamp)) throw new TaskBoardError(SHIFT_ENDED_ERROR, 409);
    }

    function requireLead(id: number, caller: string) {
        const found = shift.get(id);
        if (found?.lead_session_id !== caller)
            throw new TaskBoardError(
                'Only the registered Lead can manage this shift’s cards.',
                403,
            );
        return found;
    }

    function readWorker(id: number) {
        const worker = getWorker.get(id) as unknown as WorkerRecord | undefined;
        if (!worker) throw new TaskBoardError('Worker card not found.', 404);
        return worker;
    }

    function requireAutomationOwner(id: number, caller: string) {
        const worker = readWorker(id);
        if (worker.worker_session_id !== caller)
            throw new TaskBoardError('Only the worker can report its automation.', 403);
        requireActiveShift(worker.shift_id);
        if (worker.hidden_at !== null)
            throw new TaskBoardError('This worker card was removed.', 409);
        return worker;
    }

    return {
        workerSessionsForShift: (shiftId: number): string[] =>
            readShiftWorkers.all(shiftId).map((row) => row.worker_session_id as string),
        fleetSnapshot(): FleetSnapshot {
            const state = stack.get() as unknown as FleetState;
            const id = state.cards_shift_id;
            const workers: WorkerCard[] = [];
            if (id !== null) {
                const byWorker = new Map<number, WorkerAutomation[]>();
                const automations = currentAutomations.all(id) as unknown as Array<
                    WorkerAutomation & { worker_id: number }
                >;
                for (const { worker_id, ...automation } of automations) {
                    const entries = byWorker.get(worker_id);
                    if (entries) entries.push(automation);
                    else byWorker.set(worker_id, [automation]);
                }
                const cards = currentWorkers.all(id) as unknown as Omit<
                    WorkerCard,
                    'automations'
                >[];
                for (const card of cards)
                    workers.push({ ...card, automations: byWorker.get(card.id) ?? [] });
            }
            return {
                shift_id: id,
                revision: state.fleet_revision,
                off_shift: id !== activeShift(now()),
                starts_at: state.starts_at,
                timezone: state.timezone,
                workers,
            };
        },
        listFleetWorkers(
            caller: string,
            shiftId?: unknown,
        ): { shift_id: number; workers: AgentWorkerCard[] } {
            const id =
                shiftId !== undefined
                    ? fleetId(shiftId)
                    : (callerLatestShift.get({ caller })?.id as number | undefined);
            if (id === undefined) {
                throw new TaskBoardError(
                    'Only a registered Lead or Worker can read shift workers.',
                    403,
                );
            }
            const found = shift.get(id) as
                | {
                      lead_session_id: string | null;
                      cards_reset_at: number | null;
                      wind_down_completed_at: number | null;
                  }
                | undefined;
            const isLead = found?.lead_session_id === caller;
            const self = found && !isLead ? findWorker.get(id, caller) : undefined;
            if (!found || (!isLead && (!self || self.hidden_at !== null))) {
                throw new TaskBoardError(
                    'Only a registered Lead or Worker can read shift workers.',
                    403,
                );
            }
            if (found.wind_down_completed_at !== null)
                throw new TaskBoardError(SHIFT_ENDED_ERROR, 409);

            const byWorker = new Map<number, WorkerAutomation[]>();
            const automations = currentAutomations.all(id) as unknown as Array<
                WorkerAutomation & { worker_id: number }
            >;
            for (const { worker_id, ...automation } of automations) {
                const list = byWorker.get(worker_id);
                if (list) list.push(automation);
                else byWorker.set(worker_id, [automation]);
            }
            const cards = currentAgentWorkers.all(id) as unknown as Omit<
                AgentWorkerCard,
                'automations'
            >[];
            const visible = isLead
                ? cards
                : cards.filter((card) => card.worker_session_id === caller);
            return {
                shift_id: id,
                workers: visible.map((card) => ({
                    ...card,
                    automations: byWorker.get(card.worker_id) ?? [],
                })),
            };
        },
        resetFleetCards(caller: string, shiftId?: unknown) {
            return write(() => {
                const stamp = now();
                const activeId = activeShift(stamp);
                if (shiftId === undefined && activeId === undefined)
                    throw new TaskBoardError(SHIFT_ENDED_ERROR, 409);
                const id = fleetId(shiftId === undefined ? activeId : shiftId);
                const found = requireLead(id, caller);
                requireActiveShift(id, stamp);
                if (found.cards_reset_at !== null) return id;
                markReset.run(stamp, id);
                selectStack.run(id);
                return id;
            });
        },
        registerFleetWorker(
            caller: string,
            session: unknown,
            name: unknown,
            shiftId?: unknown,
            scheduleId?: unknown,
        ) {
            if (!isSessionId(session)) throw new TaskBoardError('A known worker chat is required.');
            if (session === caller)
                throw new TaskBoardError('The Lead chat cannot register itself as a worker.');
            const title = workerText(name, 1, 120);
            const schedule =
                scheduleId === undefined ? undefined : scheduleIdValue(scheduleId, false);
            return write(() => {
                const stamp = now();
                const displayed = stack.get()?.cards_shift_id;
                if (shiftId === undefined && displayed === null)
                    throw new TaskBoardError(
                        'Display the active shift before registering a worker.',
                        409,
                    );
                const id = fleetId(shiftId === undefined ? displayed : shiftId);
                requireLead(id, caller);
                requireActiveShift(id, stamp);
                const existing = findWorker.get(id, session);
                if (existing) {
                    if (existing.hidden_at !== null)
                        throw new TaskBoardError('This worker card was removed.', 409);
                    if (schedule !== undefined && existing.schedule_id !== schedule) {
                        updateScheduleId.run(schedule, existing.id as number);
                    }
                    return existing.id as number;
                }
                if (id !== displayed)
                    throw new TaskBoardError(
                        'Display the active shift before registering a worker.',
                        409,
                    );
                const created = insertWorker.get(id, session, title, schedule ?? null)
                    ?.id as number;
                bump.run(id);
                return created;
            });
        },
        updateFleetWorker(caller: string, worker: unknown, changes: Record<string, unknown>) {
            const id = fleetId(worker);
            if (
                changes.title === undefined &&
                changes.summary === undefined &&
                changes.status === undefined &&
                changes.schedule_id === undefined
            )
                throw new TaskBoardError('Choose a worker card field to update.');
            return write(() => {
                const saved = readWorker(id);
                if (saved.worker_session_id !== caller && saved.lead_session_id !== caller)
                    throw new TaskBoardError('This chat cannot update that worker card.', 403);
                requireActiveShift(saved.shift_id);
                const title =
                    changes.title === undefined ? saved.title : workerText(changes.title, 1, 120);
                const summary =
                    changes.summary === undefined
                        ? saved.summary
                        : workerText(changes.summary, 0, 600);
                const status = changes.status === undefined ? saved.status : changes.status;
                const schedule =
                    changes.schedule_id === undefined
                        ? saved.schedule_id
                        : scheduleIdValue(changes.schedule_id, true);
                if (status !== 'running' && status !== 'sleeping' && status !== 'finished')
                    throw new TaskBoardError('Choose running, sleeping, or finished.', 400);
                if (
                    saved.hidden_at !== null ||
                    (saved.status === 'finished' && status !== 'finished')
                )
                    throw new TaskBoardError('This worker card cannot reopen.', 409);
                const visibleChanged =
                    status !== saved.status || title !== saved.title || summary !== saved.summary;
                if (visibleChanged || schedule !== saved.schedule_id) {
                    update.run(
                        title,
                        summary,
                        status,
                        schedule,
                        visibleChanged ? now() : saved.reported_at,
                        id,
                    );
                    if (visibleChanged) bump.run(saved.shift_id);
                }
                return id;
            });
        },
        removeFleetWorker(caller: string, worker: unknown) {
            const id = fleetId(worker);
            return write(() => {
                const saved = readWorker(id);
                requireLead(saved.shift_id, caller);
                requireActiveShift(saved.shift_id);
                if (saved.hidden_at === null) {
                    hide.run(now(), id);
                    bump.run(saved.shift_id);
                }
                return {
                    worker_id: id,
                    worker_session_id: saved.worker_session_id,
                    schedule_id: saved.schedule_id,
                    project_id: saved.project_id,
                };
            });
        },
        registerFleetAutomation(
            caller: string,
            worker: unknown,
            automation: unknown,
            label: unknown,
        ) {
            const id = fleetId(worker);
            const key = automationKey(automation);
            const title = workerText(label, 1, 120);
            return write(() => {
                const saved = requireAutomationOwner(id, caller);
                const prior = findAutomation.get(id, key);
                if (prior?.label === title) {
                    return { automation_id: key, report_token: prior.report_token as string };
                }
                if (prior || saved.status === 'finished')
                    throw new TaskBoardError('This automation cannot be registered.', 409);
                const reportToken = randomBytes(32).toString('hex');
                insertAutomation.run(id, key, title, reportToken);
                bump.run(saved.shift_id);
                return { automation_id: key, report_token: reportToken };
            });
        },
        reportFleetAutomation(
            caller: string,
            worker: unknown,
            automation: unknown,
            outcome: unknown,
            detail?: unknown,
        ) {
            const id = fleetId(worker);
            const key = automationKey(automation);
            if (outcome !== 'ok' && outcome !== 'updated' && outcome !== 'failed')
                throw new TaskBoardError(
                    'Choose ok, updated, or failed for the automation outcome.',
                );
            const text = detail === undefined ? null : workerText(detail, 0, 400);
            return write(() => {
                const saved = requireAutomationOwner(id, caller);
                const result = updateAutomation.run({
                    worker: id,
                    key,
                    outcome,
                    detail: text,
                    stamp: now(),
                });
                if (!result.changes)
                    throw new TaskBoardError(
                        'Register the automation before reporting a run.',
                        404,
                    );
                bump.run(saved.shift_id);
                return key;
            });
        },
        reportAutomationByToken(token: string, outcome: unknown, detail?: unknown) {
            if (!/^[a-f0-9]{64}$/.test(token)) throw new TaskBoardError('Unauthorized', 403);
            return write(() => {
                const row = findAutomationByToken.get(token) as
                    | {
                          worker_id: number;
                          automation_id: string;
                          shift_id: number;
                          hidden_at: number | null;
                      }
                    | undefined;
                if (!row) throw new TaskBoardError('Invalid automation token.', 403);
                requireActiveShift(row.shift_id);
                if (row.hidden_at !== null)
                    throw new TaskBoardError('This worker card was removed.', 409);
                if (outcome !== 'ok' && outcome !== 'updated' && outcome !== 'failed')
                    throw new TaskBoardError(
                        'Choose ok, updated, or failed for the automation outcome.',
                    );
                const text = detail === undefined ? null : workerText(detail, 0, 400);
                updateAutomation.run({
                    worker: row.worker_id,
                    key: row.automation_id,
                    outcome,
                    detail: text,
                    stamp: now(),
                });
                bump.run(row.shift_id);
                return { worker_id: row.worker_id, automation_id: row.automation_id };
            });
        },
    };
}

export function applyFleetAction(
    fleet: ReturnType<typeof prepareCoverageFleet>,
    action: string,
    caller: string,
    input: Record<string, unknown>,
    reportingFilePath?: string,
) {
    const {
        shift_id,
        worker_id,
        worker_session_id,
        title,
        summary,
        status,
        schedule_id,
        automation_id,
        label,
        detail,
    } = input;
    switch (action) {
        case 'reset':
            return { shift_id: fleet.resetFleetCards(caller, shift_id) };
        case 'register-worker':
            return {
                worker_id: fleet.registerFleetWorker(
                    caller,
                    worker_session_id,
                    title,
                    shift_id,
                    schedule_id,
                ),
            };
        case 'update-worker':
            return {
                worker_id: fleet.updateFleetWorker(caller, worker_id, {
                    title,
                    summary,
                    status,
                    schedule_id,
                }),
            };
        case 'remove-worker':
            return { worker_id: fleet.removeFleetWorker(caller, worker_id).worker_id };
        case 'register-automation': {
            const registered = fleet.registerFleetAutomation(
                caller,
                worker_id,
                automation_id,
                label,
            );
            return {
                ...registered,
                report_path: '/automations/report',
                ...(reportingFilePath ? { reporting_file: reportingFilePath } : {}),
            };
        }
        case 'report-automation':
            return {
                automation_id: fleet.reportFleetAutomation(
                    caller,
                    worker_id,
                    automation_id,
                    status,
                    detail,
                ),
            };
        default:
            throw new TaskBoardError('Route not found.', 404);
    }
}
