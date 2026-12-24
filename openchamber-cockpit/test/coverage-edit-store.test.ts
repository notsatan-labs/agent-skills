import assert from 'node:assert/strict';
import test from 'node:test';
import { planFutureLaunchers } from '../service/coverage-edit-store.ts';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { openTaskBoard } from '../service/task-board.ts';
import {
    closeBoard,
    closeServer,
    defer,
    seedConfirmedCoverage,
    startBoardHttp,
    startFakeDesktop,
    tempCockpit,
} from './helpers.ts';

test('planFutureLaunchers keeps exact starts, reuses moved tasks, and blocks active-shift overlap', () => {
    const hour = 60 * 60_000;
    const now = Date.parse('2027-01-01T08:00Z');
    const first = now + hour;
    const next = first + 24 * hour;
    const saved = [
        {
            starts_at: first,
            ends_at: first + 8 * hour,
            effective_ends_at: first + 8 * hour,
            native_task_id: 'first',
            attempted_at: now - hour,
        },
        {
            starts_at: next,
            ends_at: next + 8 * hour,
            effective_ends_at: next + 8 * hour,
            native_task_id: 'second',
            attempted_at: now - hour,
        },
    ];
    const plan = planFutureLaunchers(
        saved,
        [
            { starts_at: first + 30 * 60_000, ends_at: first + 8 * hour },
            { starts_at: next, ends_at: next + 7 * hour },
        ],
        now,
    );
    assert.deepEqual(
        plan.shifts.map(({ action, prior }) => [action, prior?.native_task_id]),
        [
            ['move', 'first'],
            ['keep', 'second'],
        ],
    );

    const active = {
        ...saved[0],
        starts_at: now - hour,
        ends_at: now + hour,
        effective_ends_at: now + hour,
    };
    assert.throws(
        () =>
            planFutureLaunchers(
                [active],
                [{ starts_at: now + hour / 2, ends_at: now + 2 * hour }],
                now,
            ),
        { status: 409 },
    );
});

test('staged coverage edits confirm actions, retain active shifts, and support discard', (t) => {
    let time = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(time) });
    t.after(() => board.close());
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
    seedConfirmedCoverage(board, id, original);

    const requested = { ...original, starts_at_time: '10:00', ends_on: '2027-01-03' };
    assert.throws(() => board.reserveCoverageEdit(id, 2, requested), { status: 409 });
    const rev2 = board.reserveCoverageEdit(id, 1, requested);
    assert.equal(rev2, 2);
    assert.equal(board.getCoverage(id).revision, 1);

    const edit = board.getCoverageEdit(id);
    assert.ok(edit);
    const move = edit.actions.find(({ kind }) => kind === 'move');
    const arm = edit.actions.find(({ kind }) => kind === 'arm');
    assert.ok(move && arm);
    assert.equal(board.claimCoverageEditAction(id, rev2, move.id), true);
    assert.throws(() => board.discardCoverageEdit(id, rev2), { status: 409 });
    board.confirmCoverageEditLauncher(id, rev2, move.id, {
        taskId: 'launcher-1',
        nextRunAt: Date.parse('2027-01-01T10:00Z'),
    });
    assert.equal(board.claimCoverageEditAction(id, rev2, arm.id), true);
    board.confirmCoverageEditLauncher(id, rev2, arm.id, {
        taskId: 'added',
        nextRunAt: Date.parse('2027-01-03T09:00Z'),
    });
    assert.equal(board.publishCoverageEdit(id, rev2), true);
    assert.deepEqual(
        board.getCoverage(id).shifts.map(({ native_task_id }) => native_task_id),
        ['launcher-1', 'launcher-2', 'added'],
    );

    // Editing while shift 1 is active retains it in coverageDisplay
    time = Date.parse('2027-01-01T10:01Z');
    const rev3 = board.reserveCoverageEdit(id, 2, {
        ...requested,
        starts_on: '2027-01-02',
        starts_at_time: '09:00',
    });
    assert.equal(board.publishCoverageEdit(id, rev3), true);
    assert.ok(
        board
            .coverageDisplay()
            .window?.shifts.some(({ starts_at }) => starts_at === Date.parse('2027-01-01T10:00Z')),
    );

    // Unsent edit can be discarded cleanly
    const rev4 = board.reserveCoverageEdit(id, rev3, {
        ...requested,
        starts_on: '2027-01-02',
        starts_at_time: '09:00',
        ends_on: '2027-01-02',
    });
    assert.equal(board.discardCoverageEdit(id, rev4), true);
    assert.equal(board.getCoverageEdit(id), null);
});

test('HTTP coverage edits reject reporting credentials and recover lost replies after restart', async (t) => {
    const { root, directory, dbPath } = tempCockpit(t, 'coverage-edit-http-');
    const clock = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => clock);
    let board = openTaskBoard(dbPath, { now: () => new Date(clock) });
    defer(t, () => closeBoard(board));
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
    const saved = seedConfirmedCoverage(board, id, draft, {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
    });
    const original = saved.shifts[0];
    const updatedStart = Date.parse('2027-01-01T10:00Z');
    const task = {
        id: 'launcher-1',
        name: original.launcher_name,
        enabled: true,
        schedule: { kind: 'once', date: '2027-01-01', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'hi', providerID: 'fixture', modelID: 'model' },
        state: { nextRunAt: original.starts_at },
    };
    let writes = 0;
    let hideTask = false;
    await startFakeDesktop(t, root, async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const { action } = JSON.parse(body);
        if (action === 'schedule.list') {
            res.end(JSON.stringify({ tasks: hideTask ? [] : [task] }));
        } else {
            writes++;
            task.schedule.time = '10:00';
            task.state.nextRunAt = updatedStart;
            hideTask = true;
            req.socket.destroy();
        }
    });

    let http = await startBoardHttp(t, board, { directory });
    const headers = {
        authorization: 'Bearer dashboard-fixture',
        'content-type': 'application/json',
    };
    const editUrl = () => `${http.origin}/coverage/${id}/edit`;
    assert.equal(
        (
            await fetch(editUrl(), {
                method: 'POST',
                headers: { ...headers, authorization: 'Bearer reporting-fixture' },
                body: JSON.stringify({ expected_revision: 1 }),
            })
        ).status,
        403,
    );
    const { edit } = await (
        await fetch(editUrl(), {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...draft, starts_at_time: '10:00', expected_revision: 1 }),
        })
    ).json();
    const apply = () =>
        fetch(`${editUrl()}/2/actions/${edit.actions[0].id}`, { method: 'POST', headers });
    assert.equal((await apply()).status, 503);
    assert.equal(writes, 1);

    await closeServer(http.server);
    board.close();
    board = openTaskBoard(dbPath, { now: () => new Date(clock) });
    http = await startBoardHttp(t, board, { directory });
    hideTask = false;
    const recovered = await apply();
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).edit, null);
    assert.equal(board.coverageDisplay().window?.starts_at, updatedStart);
    assert.equal(writes, 1);
});
