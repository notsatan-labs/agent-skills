import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { reportTools } from '../agent/tools.ts';
import type { FleetSnapshot } from '../contracts.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { seedConfirmedCoverage, startBoardHttp, startFakeDesktop, tempCockpit } from './helpers.ts';

function fleetFixture(t: TestContext) {
    let clock = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    t.after(() => board.close());
    const [first, second] = seedConfirmedCoverage(
        board,
        '435f6546-3ccb-4c56-ae57-bd8bef48a92d',
    ).shifts;
    clock = first.starts_at + 60_000;
    board.registerCoverageLead(first.id, 'launcher-1', 'ses_lead-one');
    return {
        board,
        first,
        second,
        advanceTo: (stamp: number) => {
            clock = stamp;
        },
    };
}

test('automations pin failures at top, sort by most recent run, and reject stale shift writes', (t) => {
    const { board, first, second, advanceTo } = fleetFixture(t);
    assert.equal(board.resetFleetCards('ses_lead-one', first.id), first.id);
    const worker = board.registerFleetWorker(
        'ses_lead-one',
        'ses_worker-one',
        'First worker',
        first.id,
    );
    assert.throws(() => board.updateFleetWorker('ses_other', worker, { summary: 'Wrong actor' }), {
        status: 403,
    });

    board.registerFleetAutomation('ses_worker-one', worker, '1', 'Gateway');
    board.registerFleetAutomation('ses_worker-one', worker, '2', 'Queue');
    board.registerFleetAutomation('ses_worker-one', worker, '10', 'Certs');
    // Unrun order preserves registration order ('1', '2', '10' — not lexical '1', '10', '2')
    assert.deepEqual(
        board.fleetSnapshot().workers[0].automations.map((a) => a.automation_id),
        ['1', '2', '10'],
    );

    const t1 = first.starts_at + 60_000;
    board.reportFleetAutomation('ses_worker-one', worker, '1', 'ok');
    advanceTo(t1 + 60_000);
    board.reportFleetAutomation('ses_worker-one', worker, '2', 'failed', 'Timeout');
    advanceTo(t1 + 120_000);
    board.reportFleetAutomation('ses_worker-one', worker, '10', 'updated', 'New alert');

    // Failure ('2') stays pinned at top even though '10' ran more recently; then '10', then '1'
    const ordered = board.fleetSnapshot().workers[0].automations;
    assert.deepEqual(
        ordered.map((a) => [a.automation_id, a.outcome]),
        [
            ['2', 'failed'],
            ['10', 'updated'],
            ['1', 'ok'],
        ],
    );
    // Once '2' recovers with 'ok', it drops into normal most-recent ordering
    advanceTo(t1 + 180_000);
    board.reportFleetAutomation('ses_worker-one', worker, '2', 'ok');
    assert.deepEqual(
        board.fleetSnapshot().workers[0].automations.map((a) => a.automation_id),
        ['2', '10', '1'],
    );

    // Shift handoff blocks stale worker writes with SHIFT_ENDED
    advanceTo(second.starts_at + 60_000);
    board.registerCoverageLead(second.id, 'launcher-2', 'ses_lead-two');
    assert.equal(board.resetFleetCards('ses_lead-two'), second.id);
    const incoming = board.registerFleetWorker('ses_lead-two', 'ses_worker-two', 'Current worker');
    const snapshot = board.fleetSnapshot();
    assert.throws(
        () =>
            board.updateFleetWorker('ses_worker-one', worker, {
                summary: 'Late',
                status: 'finished',
            }),
        /SHIFT_ENDED/,
    );
    assert.throws(
        () => board.reportFleetAutomation('ses_worker-one', worker, '1', 'ok'),
        /SHIFT_ENDED/,
    );
    assert.deepEqual(board.fleetSnapshot(), snapshot);
    assert.equal(snapshot.workers[0].id, incoming);
});

test('standalone automation tokens report directly, stay redacted from panel JSON, and enforce SHIFT_ENDED', async (t) => {
    const { board, first, advanceTo } = fleetFixture(t);
    const { directory } = tempCockpit(t, 'coverage-fleet-');
    const token = 'b'.repeat(64);
    const { port, origin } = await startBoardHttp(t, board, { directory, reportingToken: token });
    const file = reportingFile(directory);
    publishReportingAddress(file, port, token);
    const tools = reportTools(file);
    const act = async (name: string, sessionID: string, input: Record<string, unknown>) => {
        const tool = tools.find((entry) => entry.name === name);
        assert.ok(tool);
        return JSON.parse(
            (await tool.execute(input, { sessionID, signal: AbortSignal.timeout(5000) })).content,
        );
    };

    assert.deepEqual(await act('cpk_reset_cards', 'ses_lead-one', {}), { shift_id: first.id });
    const { worker_id } = await act('cpk_register_worker', 'ses_lead-one', {
        worker_session_id: 'ses_worker-one',
        title: 'Queue watch',
    });
    const registered = await act('cpk_register_automation', 'ses_worker-one', {
        worker_id,
        automation_id: '1',
        label: 'Poll',
    });
    assert.equal(registered.automation_id, '1');
    assert.equal(registered.report_path, '/automations/report');
    assert.equal(registered.reporting_file, file);
    assert.match(registered.report_token, /^[a-f0-9]{64}$/);

    // Invalid token rejected; valid standalone token updates automation without model turn
    assert.equal(
        (
            await fetch(`${origin}/automations/report`, {
                method: 'POST',
                headers: { authorization: 'Bearer wrong', 'content-type': 'application/json' },
                body: JSON.stringify({ status: 'updated' }),
            })
        ).status,
        401,
    );
    const reported = await fetch(`${origin}/automations/report`, {
        method: 'POST',
        headers: {
            authorization: `Bearer ${registered.report_token}`,
            'content-type': 'application/json',
        },
        body: JSON.stringify({ status: 'updated', detail: '2 new alerts' }),
    });
    assert.equal(reported.status, 200);

    // Panel snapshot shows updated outcome and NEVER leaks report_token
    const workersRes = await fetch(`${origin}/on-call/workers`, {
        headers: { authorization: 'Bearer dashboard-fixture' },
    });
    const rawText = await workersRes.text();
    assert.equal(rawText.includes(registered.report_token), false);
    const cards: FleetSnapshot = JSON.parse(rawText);
    assert.equal(cards.workers[0].automations[0].outcome, 'updated');
    assert.equal(cards.workers[0].automations[0].detail, '2 new alerts');

    // After shift ends, standalone script receives 409 SHIFT_ENDED
    advanceTo(first.ends_at + 1000);
    const stale = await fetch(`${origin}/automations/report`, {
        method: 'POST',
        headers: {
            authorization: `Bearer ${registered.report_token}`,
            'content-type': 'application/json',
        },
        body: JSON.stringify({ status: 'ok' }),
    });
    assert.equal(stale.status, 409);
    assert.match(await stale.text(), /SHIFT_ENDED/);
});

test('worker schedule_id is stored in SQLite, scoped in cpk_get_workers, omitted from panel JSON, and readable during wind-down', async (t) => {
    const { board, first, advanceTo } = fleetFixture(t);
    const { directory } = tempCockpit(t, 'coverage-schedule-id-');
    const token = 'c'.repeat(64);
    const { port, origin } = await startBoardHttp(t, board, { directory, reportingToken: token });
    const file = reportingFile(directory);
    publishReportingAddress(file, port, token);
    const tools = reportTools(file);
    const act = async (name: string, sessionID: string, input: Record<string, unknown> = {}) => {
        const tool = tools.find((entry) => entry.name === name);
        assert.ok(tool);
        return JSON.parse(
            (await tool.execute(input, { sessionID, signal: AbortSignal.timeout(5000) })).content,
        );
    };

    await act('cpk_reset_cards', 'ses_lead-one');
    const w1 = await act('cpk_register_worker', 'ses_lead-one', {
        worker_session_id: 'ses_worker-1',
        title: 'Alerts',
        schedule_id: 'sched-alerts-1',
    });
    const w2 = await act('cpk_register_worker', 'ses_lead-one', {
        worker_session_id: 'ses_worker-2',
        title: 'Pull Requests',
    });
    // Worker can store/update its own schedule_id via cpk_update_card without changing reported_at
    const before = (await act('cpk_get_workers', 'ses_lead-one')).workers.find(
        (w: { worker_id: number }) => w.worker_id === w2.worker_id,
    );
    assert.equal(before.reported_at, null);
    await act('cpk_update_card', 'ses_worker-2', {
        worker_id: w2.worker_id,
        schedule_id: 'sched-prs-1',
    });
    await act('cpk_register_automation', 'ses_worker-1', {
        worker_id: w1.worker_id,
        automation_id: 'alerts-poll',
        label: 'Alerts poll',
    });

    // Lead sees all workers + schedule_ids + automations (never report_token)
    const leadView = await act('cpk_get_workers', 'ses_lead-one');
    assert.equal(leadView.shift_id, first.id);
    assert.deepEqual(
        leadView.workers.map((w: { title: string; schedule_id: string | null }) => [
            w.title,
            w.schedule_id,
        ]),
        [
            ['Alerts', 'sched-alerts-1'],
            ['Pull Requests', 'sched-prs-1'],
        ],
    );
    assert.equal(leadView.workers[1].reported_at, null);
    assert.equal('report_token' in leadView.workers[0].automations[0], false);

    // Worker sees ONLY its own card + schedule_id; outsider gets 403
    const workerView = await act('cpk_get_workers', 'ses_worker-2');
    assert.equal(workerView.workers.length, 1);
    assert.equal(workerView.workers[0].worker_id, w2.worker_id);
    assert.equal(workerView.workers[0].schedule_id, 'sched-prs-1');
    await assert.rejects(act('cpk_get_workers', 'ses_outsider'), /registered Lead or Worker/);

    // Panel /on-call/workers omits schedule_id
    const panelRes = await fetch(`${origin}/on-call/workers`, {
        headers: { authorization: 'Bearer dashboard-fixture' },
    });
    const panelText = await panelRes.text();
    assert.equal(panelText.includes('sched-alerts-1'), false);
    assert.equal(panelText.includes('sched-prs-1'), false);

    // Clearing schedule_id to null works
    await act('cpk_update_card', 'ses_lead-one', {
        worker_id: w1.worker_id,
        schedule_id: null,
    });
    assert.equal((await act('cpk_get_workers', 'ses_worker-1')).workers[0].schedule_id, null);

    // Readable during wind-down (after ends_at), blocked with SHIFT_ENDED after wind-down completes
    advanceTo(first.ends_at + 1000);
    assert.equal((await act('cpk_get_workers', 'ses_lead-one')).workers.length, 2);
    assert.equal(
        (await act('cpk_get_workers', 'ses_worker-2')).workers[0].schedule_id,
        'sched-prs-1',
    );
    board.completeWindDown('ses_lead-one');
    await assert.rejects(act('cpk_get_workers', 'ses_lead-one'), /SHIFT_ENDED/);
    await assert.rejects(act('cpk_get_workers', 'ses_worker-2'), /SHIFT_ENDED/);
});

test('cpk_remove_worker_card immediately deletes worker schedules, force-stops chat, and blocks all writes', async (t) => {
    const { board } = fleetFixture(t);
    const { root, directory } = tempCockpit(t, 'coverage-remove-stop-');
    const token = 'd'.repeat(64);
    const stopped: string[] = [];
    const deletedSchedules: string[] = [];
    await startFakeDesktop(t, root, async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const payload = JSON.parse(text);
        if (payload.action === 'schedule.list') {
            res.end(
                JSON.stringify({
                    tasks: [
                        {
                            id: 'sched-worker-enabled',
                            enabled: true,
                            targetSessionId: 'ses_worker-kill',
                        },
                        {
                            id: 'sched-worker-disabled',
                            enabled: false,
                            targetSessionId: 'ses_worker-kill',
                        },
                        {
                            id: 'sched-unrelated',
                            enabled: true,
                            targetSessionId: 'ses_someone-else',
                        },
                    ],
                }),
            );
        } else if (payload.action === 'schedule.delete') {
            deletedSchedules.push(payload.input.taskId);
            res.end(JSON.stringify({ deleted: true, tasks: [] }));
        }
    });
    const { port } = await startBoardHttp(t, board, {
        directory,
        reportingToken: token,
        sessionControl: {
            async stop(sessionId) {
                stopped.push(sessionId);
            },
        },
    });
    const file = reportingFile(directory);
    publishReportingAddress(file, port, token);
    const tools = reportTools(file);
    const act = async (name: string, sessionID: string, input: Record<string, unknown> = {}) => {
        const tool = tools.find((entry) => entry.name === name);
        assert.ok(tool);
        return JSON.parse(
            (await tool.execute(input, { sessionID, signal: AbortSignal.timeout(5000) })).content,
        );
    };

    await act('cpk_reset_cards', 'ses_lead-one');
    // Lead cannot register its own chat as a worker
    await assert.rejects(
        act('cpk_register_worker', 'ses_lead-one', {
            worker_session_id: 'ses_lead-one',
            title: 'Self',
        }),
        /Lead chat cannot register itself/,
    );
    const { worker_id } = await act('cpk_register_worker', 'ses_lead-one', {
        worker_session_id: 'ses_worker-kill',
        title: 'Runaway worker',
        schedule_id: 'sched-unrelated',
    });

    const removed = await act('cpk_remove_worker_card', 'ses_lead-one', { worker_id });
    assert.deepEqual(removed, { worker_id, stopped: true });
    assert.deepEqual(stopped, ['ses_worker-kill']);
    // Deletes enabled + disabled schedules owned by the worker, NEVER an unrelated schedule
    assert.deepEqual(deletedSchedules.sort(), ['sched-worker-disabled', 'sched-worker-enabled']);

    // Worker disappears from dashboard and cpk_get_workers, and is blocked from reports + cards
    assert.equal(board.fleetSnapshot().workers.length, 0);
    assert.equal((await act('cpk_get_workers', 'ses_lead-one')).workers.length, 0);
    await assert.rejects(
        act('cpk_update_card', 'ses_worker-kill', { worker_id, summary: 'Still here' }),
        /cannot reopen/,
    );
    await assert.rejects(
        act('cpk_create_ticket', 'ses_worker-kill', {
            origin: 'on_call',
            title: 'Zombie finding',
            body_md: 'Should be blocked.',
            report_status: 'fyi',
        }),
        /SHIFT_ENDED/,
    );
});
