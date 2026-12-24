import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { coverageEditSnapshot } from '../service/coverage-launch.ts';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('reserving a future edit keeps the published schedule and saves owned actions', (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'coverage-edit-store-'));
    const path = join(directory, 'board.sqlite');
    let time = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(path, { now: () => new Date(time) });
    const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
    t.after(() => {
        db.close();
        board.close();
        rmSync(directory, { recursive: true, force: true });
    });
    const id = '8feb91f2-6c88-42ca-a73b-bddd596194bd';
    const original = {
        mode: 'business_hours',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    };
    const owner = {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: '0'.repeat(64),
    };
    const window = board.reserveCoverage(id, original, owner);
    for (const shift of window.shifts) {
        board.claimCoverageLauncher(shift.id);
        board.confirmCoverageLauncher(shift.id, {
            taskId: `owned-${shift.occurrence}`,
            nextRunAt: shift.starts_at,
        });
    }
    const before = board.coverageDisplay().window;
    const requested = { ...original, starts_at_time: '10:00', ends_on: '2027-01-03' };
    assert.equal(typeof board.reserveCoverageEdit, 'function');
    assert.throws(() => board.reserveCoverageEdit(id, 2, requested), { status: 409 });
    assert.equal(board.reserveCoverageEdit(id, 1, requested), 2);
    assert.equal(board.reserveCoverageEdit(id, 1, requested), 2);
    assert.throws(() => board.reserveCoverageEdit(id, 1, { ...requested, ends_at_time: '15:00' }), {
        status: 409,
    });
    assert.deepEqual(board.coverageDisplay().window, before);
    assert.equal(board.getCoverage(id).revision, 1);
    assert.throws(() => board.reserveCancellation(id, 1), { status: 409 });
    assert.throws(
        () =>
            board.reserveCoverage(
                'c2d7ce77-a5dc-42f0-a181-2c09e41de4c4',
                { ...original, starts_on: '2027-01-03', ends_on: '2027-01-03' },
                owner,
            ),
        { status: 409 },
    );
    const staged = db
        .prepare(`
        SELECT shift.launcher_name, shift.native_task_id, action.kind
        FROM coverage_shifts AS shift LEFT JOIN coverage_edit_actions AS action
            ON action.next_shift_id = shift.id
        WHERE shift.window_id = ? AND shift.window_revision = 2 ORDER BY shift.occurrence
    `)
        .all(id);
    assert.deepEqual(
        staged.map((row) => Object.values(row)),
        [
            [`On-Call launcher · ${id}:1:1`, null, 'move'],
            [`On-Call launcher · ${id}:1:2`, 'owned-2', null],
            [`On-Call launcher · ${id}:2:3`, null, 'arm'],
        ],
    );
    const move = db.prepare("SELECT id FROM coverage_edit_actions WHERE kind = 'move'").get();
    const action = move?.id as number;
    assert.equal(typeof board.claimCoverageEditAction, 'function');
    assert.equal(board.claimCoverageEditAction(id, 1, action), false);
    assert.equal(board.claimCoverageEditAction(id, 2, action), true);
    assert.equal(board.claimCoverageEditAction(id, 2, action), false);
    const proposedStart = Date.parse('2027-01-01T10:00Z');
    assert.throws(
        () =>
            board.confirmCoverageEditLauncher(id, 2, action, {
                taskId: 'wrong-id',
                nextRunAt: proposedStart,
            }),
        { status: 409 },
    );
    assert.equal(
        board.confirmCoverageEditLauncher(id, 2, action, {
            taskId: 'owned-1',
            nextRunAt: proposedStart,
        }),
        true,
    );
    assert.equal(
        board.confirmCoverageEditLauncher(id, 2, action, {
            taskId: 'owned-1',
            nextRunAt: proposedStart,
        }),
        false,
    );
    assert.equal(board.getCoverage(id).revision, 1);
    assert.equal(
        board.coverageDisplay().window?.shifts[0].starts_at,
        Date.parse('2027-01-01T09:00Z'),
    );
    assert.throws(() => board.publishCoverageEdit(id, 2), { status: 409 });
    const arm = db.prepare("SELECT id FROM coverage_edit_actions WHERE kind = 'arm'").get()
        ?.id as number;
    assert.equal(board.claimCoverageEditAction(id, 2, arm), true);
    board.confirmCoverageEditLauncher(id, 2, arm, {
        taskId: 'added',
        nextRunAt: Date.parse('2027-01-03T09:00Z'),
    });
    assert.equal(board.publishCoverageEdit(id, 2), true);
    assert.equal(board.publishCoverageEdit(id, 2), false);
    assert.equal(board.getCoverage(id).revision, 2);
    assert.deepEqual(
        board.getCoverage(id).shifts.map(({ native_task_id }) => native_task_id),
        ['owned-1', 'owned-2', 'added'],
    );

    time = proposedStart + 60_000;
    const active = board.getCoverage(id).shifts[0];
    assert.equal(
        board.reserveCoverageEdit(id, 2, {
            ...requested,
            starts_on: '2027-01-02',
            starts_at_time: '09:00',
        }),
        3,
    );
    assert.equal(board.publishCoverageEdit(id, 3), true);
    assert.ok(
        board
            .coverageDisplay()
            .window?.shifts.some(
                ({ starts_at, ends_at }) =>
                    starts_at === active.starts_at && ends_at === active.ends_at,
            ),
    );
    assert.equal(
        db.prepare('SELECT window_revision FROM coverage_shifts WHERE id = ?').get(active.id)
            ?.window_revision,
        2,
    );
    const laterId = 'f50ff612-14fe-4716-8740-f42f87a5bf08';
    const later = { ...original, mode: 'continuous', ends_on: '2027-01-01' };
    assert.throws(
        () =>
            board.reserveCoverage(
                laterId,
                {
                    ...later,
                    starts_at_time: '11:00',
                    ends_at_time: '12:00',
                },
                owner,
            ),
        { status: 409 },
    );
    const evening = board.reserveCoverage(
        laterId,
        {
            ...later,
            starts_at_time: '18:00',
            ends_at_time: '19:00',
        },
        owner,
    ).shifts[0];
    board.claimCoverageLauncher(evening.id);
    board.confirmCoverageLauncher(evening.id, { taskId: 'evening', nextRunAt: evening.starts_at });
    assert.equal(board.coverageDisplay().window?.id, id);
    assert.throws(() => board.reserveCancellation(id, 3), { status: 409 });
    assert.equal(
        board.reserveCoverageEdit(id, 3, {
            ...requested,
            starts_on: '2027-01-02',
            starts_at_time: '09:00',
            ends_on: '2027-01-02',
        }),
        4,
    );
    const removal = board.getCoverageEdit(id)?.actions[0];
    assert.ok(removal);
    assert.equal(removal.kind, 'disable');
    assert.equal(board.claimCoverageEditAction(id, 4, removal.id), true);
    assert.throws(
        () => board.confirmCoverageEditDisable(id, 4, removal.id, 'owned-2', 'disabled'),
        { status: 409 },
    );
    assert.equal(board.confirmCoverageEditDisable(id, 4, removal.id, 'added', 'disabled'), true);
    assert.equal(board.publishCoverageEdit(id, 4), true);
    assert.deepEqual(
        board.getCoverage(id).shifts.map(({ native_task_id }) => native_task_id),
        ['owned-2'],
    );
    assert.equal(
        db
            .prepare('SELECT disabled_at FROM coverage_shifts WHERE id = ?')
            .get(removal.previous_shift_id)?.disabled_at,
        time,
    );
    assert.throws(() => board.reserveCancellation(id, 4), { status: 409 });
});

test('a read-only service rejects new coverage edit reservations', async (t) => {
    const board = openTaskBoard(':memory:', { now: () => new Date('2027-01-01T08:00Z') });
    const server = createBoardServer(board, 'dashboard-fixture', tmpdir(), 'reporter-fixture');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        board.close();
    });
    const id = '039b9664-5ec4-4048-a1f2-d6baed64d5b5';
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/coverage/${id}/edit`;
    const reserve = (role: string) =>
        fetch(url, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${role}-fixture`,
                'content-type': 'application/json',
            },
            body: JSON.stringify({ expected_revision: 1 }),
        });
    assert.equal((await reserve('reporter')).status, 403);
    assert.equal((await reserve('dashboard')).status, 503);
    assert.equal(board.getCoverageEdit(id), null);
    const draft = {
        mode: 'continuous',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-01',
        ends_at_time: '17:00',
    };
    const original = board.reserveCoverage(id, draft, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    }).shifts[0];
    board.claimCoverageLauncher(original.id);
    board.confirmCoverageLauncher(original.id, { taskId: 'owned', nextRunAt: original.starts_at });
    const revision = board.reserveCoverageEdit(id, 1, { ...draft, ends_at_time: '16:00' });
    assert.deepEqual(board.getCoverageEdit(id)?.actions, []);
    const finalized = await fetch(`${url}/${revision}/finalize`, {
        method: 'POST',
        headers: { authorization: 'Bearer dashboard-fixture' },
    });
    assert.equal(finalized.status, 200);
    assert.equal((await finalized.json()).window.ends_at_time, '16:00');
});

test('an edit waits for an overlapping old launcher to be retired before arming its replacement', (t) => {
    const time = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(time) });
    t.after(() => board.close());
    const id = 'c7420fba-79ad-42e4-9d35-cccf73ef7d5d';
    const draft = {
        mode: 'business_hours',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    };
    const original = board.reserveCoverage(id, draft, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    });
    for (const shift of original.shifts) {
        board.claimCoverageLauncher(shift.id);
        board.confirmCoverageLauncher(shift.id, {
            taskId: `owned-${shift.occurrence}`,
            nextRunAt: shift.starts_at,
        });
    }
    const revision = board.reserveCoverageEdit(id, 1, {
        ...draft,
        mode: 'continuous',
        starts_at_time: '10:00',
    });
    const pending = board.getCoverageEdit(id);
    const move = pending?.actions.find(({ kind }) => kind === 'move');
    const disable = pending?.actions.find(({ kind }) => kind === 'disable');
    assert.ok(move && disable);
    assert.equal(board.claimCoverageEditAction(id, revision, move.id), false);
    assert.equal(board.claimCoverageEditAction(id, revision, disable.id), true);
    assert.equal(board.claimCoverageEditAction(id, revision, move.id), false);
    board.confirmCoverageEditDisable(id, revision, disable.id, 'owned-2', 'disabled');
    assert.equal(board.claimCoverageEditAction(id, revision, move.id), true);
});

test('an unsent edit can be discarded without making a stale revision reusable', (t) => {
    let time = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(time) });
    t.after(() => board.close());
    const id = '84a1b445-367b-4526-a1a0-b537974c5532';
    const draft = {
        mode: 'business_hours',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-01',
        ends_at_time: '17:00',
    };
    const original = board.reserveCoverage(id, draft, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    }).shifts[0];
    board.claimCoverageLauncher(original.id);
    board.confirmCoverageLauncher(original.id, { taskId: 'owned', nextRunAt: original.starts_at });
    const request = { ...draft, starts_at_time: '08:30', ends_on: '2027-01-02' };
    const revision = board.reserveCoverageEdit(id, 1, request);
    const arm = board.getCoverageEdit(id)?.actions.find(({ kind }) => kind === 'arm');
    assert.ok(arm);
    assert.equal(board.claimCoverageEditAction(id, revision, arm.id), true);
    assert.throws(() => board.discardCoverageEdit(id, revision), { status: 409 });
    time = Date.parse('2027-01-02T09:01Z');
    assert.equal(board.skipExpiredCoverageEditArm(id, revision, arm.id), false);
    assert.equal(board.rejectCoverageEditArm(id, revision, arm.id), true);
    assert.equal(board.skipExpiredCoverageEditArm(id, revision, arm.id), true);
    assert.equal(
        board.getCoverageEdit(id)?.actions.find(({ id }) => id === arm.id)?.skipped_at,
        time,
    );
    assert.equal(board.discardCoverageEdit(id, revision), true);
    assert.equal(board.getCoverage(id).revision, 1);
    assert.equal(board.getCoverageEdit(id), null);
    assert.equal(board.claimCoverageEditAction(id, revision, arm.id), false);

    time = Date.parse('2027-01-01T08:00Z');
    assert.equal(board.reserveCoverageEdit(id, 1, request), revision + 1);
    assert.throws(() => board.publishCoverageEdit(id, revision), { status: 409 });
});

test('a partially applied edit preserves an original whose unsent move expired', (t) => {
    let time = Date.parse('2027-01-01T07:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(time) });
    t.after(() => board.close());
    const id = '85170d35-9981-4a6c-97a3-dc3443f3613c';
    const draft = {
        mode: 'business_hours',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    };
    const original = board.reserveCoverage(id, draft, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    });
    for (const shift of original.shifts) {
        board.claimCoverageLauncher(shift.id);
        board.confirmCoverageLauncher(shift.id, {
            taskId: `owned-${shift.occurrence}`,
            nextRunAt: shift.starts_at,
        });
    }
    const revision = board.reserveCoverageEdit(id, 1, { ...draft, timezone: 'Etc/GMT-1' });
    const pending = board.getCoverageEdit(id);
    assert.ok(pending);
    const [first, second] = pending.actions;
    assert.equal(board.claimCoverageEditAction(id, revision, second.id), true);
    board.confirmCoverageEditLauncher(id, revision, second.id, {
        taskId: 'owned-2',
        nextRunAt: Date.parse('2027-01-02T08:00Z'),
    });
    time = Date.parse('2027-01-01T08:01Z');
    assert.equal(board.claimCoverageEditAction(id, revision, first.id), false);
    assert.throws(() => board.discardCoverageEdit(id, revision), { status: 409 });
    assert.equal(
        board.keepUnsentCoverageEditOriginal(id, revision, first.id, 'owned-1', 'retained'),
        true,
    );
    assert.equal(board.publishCoverageEdit(id, revision), true);
    assert.equal(coverageEditSnapshot(board, id, false).skipped, true);
    assert.deepEqual(
        board.getCoverage(id).shifts.map((shift) => [shift.native_task_id, shift.starts_at]),
        [
            ['owned-1', Date.parse('2027-01-01T09:00Z')],
            ['owned-2', Date.parse('2027-01-02T08:00Z')],
        ],
    );
    const nextRevision = board.reserveCoverageEdit(id, revision, draft);
    const recovered = coverageEditSnapshot(board, id, false);
    assert.equal(recovered.edit?.revision, nextRevision);
    assert.equal(recovered.window.revision, revision);
    assert.equal(recovered.skipped, true);
});

test('a kept launcher can still be edited or cancelled after the revised dates end', (t) => {
    let time = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(time) });
    t.after(() => board.close());
    const id = '631c2bf9-b5b0-4bde-9ab1-85add739414f';
    const draft = {
        mode: 'continuous',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-03',
        starts_at_time: '09:00',
        ends_on: '2027-01-03',
        ends_at_time: '17:00',
    };
    const original = board.reserveCoverage(id, draft, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    }).shifts[0];
    board.claimCoverageLauncher(original.id);
    board.confirmCoverageLauncher(original.id, { taskId: 'owned', nextRunAt: original.starts_at });
    const revision = board.reserveCoverageEdit(id, 1, {
        ...draft,
        mode: 'business_hours',
        starts_on: '2027-01-01',
        ends_on: '2027-01-02',
    });
    const actions = board.getCoverageEdit(id)?.actions;
    const arm = actions?.find(({ kind }) => kind === 'arm');
    const move = actions?.find(({ kind }) => kind === 'move');
    assert.ok(arm && move);
    board.claimCoverageEditAction(id, revision, arm.id);
    board.confirmCoverageEditLauncher(id, revision, arm.id, {
        taskId: 'addition',
        nextRunAt: Date.parse('2027-01-02T09:00Z'),
    });
    time = Date.parse('2027-01-01T09:01Z');
    assert.equal(
        board.keepUnsentCoverageEditOriginal(id, revision, move.id, 'owned', 'retained'),
        true,
    );
    assert.equal(board.publishCoverageEdit(id, revision), true);
    time = Date.parse('2027-01-02T18:00Z');
    assert.equal(board.coverageDisplay().window?.id, id);
    const followup = board.reserveCoverageEdit(id, revision, { ...draft, starts_at_time: '10:00' });
    assert.equal(board.discardCoverageEdit(id, followup), true);
    board.reserveCancellation(id, revision);
    assert.equal(board.getCoverage(id).cancellation_requested_at, time);
});

test('the dashboard publishes a moved launcher by exact readback after restart', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-edit-http-'));
    const directory = join(root, 'guest-data', 'cockpit');
    const chats = join(root, 'chats');
    mkdirSync(directory, { recursive: true });
    const projectId = 'openchamber:chats';
    const storageId = `path_${Buffer.from(chats.replaceAll('\\', '/')).toString('base64url')}`;
    const clock = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => clock);
    const pathToDb = join(directory, 'board.sqlite');
    let board = openTaskBoard(pathToDb, { now: () => new Date(clock) });
    let service = createBoardServer(board, 'dashboard-fixture', directory, 'reporter-fixture', {
        allowCoverageWrites: true,
    });
    const id = '663805f9-8410-4790-b9d5-40aa55a4d74b';
    const draft = {
        mode: 'continuous',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-01',
        ends_at_time: '17:00',
    };
    const original = board.reserveCoverage(id, draft, {
        projectId,
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    }).shifts[0];
    const task = {
        id: 'native-owned',
        name: original.launcher_name,
        enabled: true,
        schedule: { kind: 'once', date: '2027-01-01', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'hi', providerID: 'fixture', modelID: 'model' },
        state: { nextRunAt: original.starts_at },
    };
    board.claimCoverageLauncher(original.id);
    board.confirmCoverageLauncher(original.id, { taskId: task.id, nextRunAt: original.starts_at });
    service.listen(0, '127.0.0.1');
    await once(service, 'listening');
    let origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    const headers = {
        authorization: 'Bearer dashboard-fixture',
        'content-type': 'application/json',
    };
    const updatedStart = Date.parse('2027-01-01T10:00Z');
    let writes = 0;
    let hideTask = false;
    const desktop = createServer(async (req, res) => {
        if (req.url === '/api/guests/cockpit/service/request') {
            const health = await fetch(`${origin}/health`, { headers });
            res.end(JSON.stringify({ status: health.status, body: await health.text() }));
            return;
        }
        if (req.url === `/api/projects/${storageId}/identity`) {
            res.end(JSON.stringify({ projectId: storageId, identity: null }));
            return;
        }
        let body = '';
        for await (const chunk of req) body += chunk;
        const { action, input } = JSON.parse(body);
        if (action === 'projects.list') {
            res.end(JSON.stringify({ projects: [{ id: projectId, path: chats }] }));
        } else if (action === 'schedule.list') {
            res.end(JSON.stringify({ tasks: hideTask ? [] : [task] }));
        } else {
            writes++;
            assert.equal(action, 'schedule.update');
            assert.deepEqual(input, {
                projectId,
                taskId: task.id,
                once: '2027-01-01',
                time: '10:00',
                timezone: 'UTC',
            });
            assert.equal(board.getCoverageEdit(id)?.actions[0].attempted_at, clock);
            task.schedule.time = '10:00';
            task.state.nextRunAt = updatedStart;
            hideTask = true;
            req.socket.destroy();
        }
    });
    desktop.listen(0, '127.0.0.1');
    await once(desktop, 'listening');
    t.after(async () => {
        await Promise.all(
            [service, desktop].map(
                (server) => new Promise<void>((done) => server.close(() => done())),
            ),
        );
        board.close();
        rmSync(root, { recursive: true, force: true });
    });
    writeFileSync(
        join(root, 'settings.json'),
        JSON.stringify({
            desktopLocalPort: (desktop.address() as AddressInfo).port,
        }),
    );
    const path = () => `${origin}/coverage/${id}/edit`;
    const reserve = await fetch(path(), {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...draft, starts_at_time: '10:00', expected_revision: 1 }),
    });
    assert.equal(reserve.status, 200);
    const { edit } = await reserve.json();
    assert.equal(edit.revision, 2);
    assert.equal(edit.actions[0].kind, 'move');
    const apply = () =>
        fetch(`${path()}/2/actions/${edit.actions[0].id}`, { method: 'POST', headers });
    assert.equal((await apply()).status, 503);
    assert.equal(board.coverageDisplay().window?.starts_at, original.starts_at);
    const pending = await (await fetch(`${origin}/coverage/pending`, { headers })).json();
    assert.deepEqual(
        pending.edits.map((draft: { id: string }) => draft.id),
        [id],
    );
    assert.equal(writes, 1);
    await new Promise<void>((done) => service.close(() => done()));
    board.close();
    board = openTaskBoard(pathToDb, { now: () => new Date(clock) });
    service = createBoardServer(board, 'dashboard-fixture', directory, 'reporter-fixture');
    service.listen(0, '127.0.0.1');
    await once(service, 'listening');
    origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    const restored = await (await fetch(path(), { headers })).json();
    assert.equal(restored.window.can_schedule, false);
    assert.equal(restored.edit.actions[0].attempted_at, clock);
    hideTask = false;
    const result = await apply();
    assert.equal(result.status, 200);
    assert.equal((await result.json()).edit, null);
    assert.equal(board.coverageDisplay().window?.starts_at, updatedStart);
    assert.equal(board.getCoverage(id).shifts[0].native_task_id, task.id);
    assert.deepEqual(
        (await (await fetch(`${origin}/coverage/pending`, { headers })).json()).edits,
        [],
    );
    assert.equal((await apply()).status, 200);
    assert.equal(writes, 1);
});
