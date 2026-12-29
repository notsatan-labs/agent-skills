import assert from 'node:assert/strict';
import test from 'node:test';
import { reportTools } from '../agent/tools.ts';
import { sweepDueForceStops, WIND_DOWN_GRACE_MS } from '../service/coverage-launch.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { seedConfirmedCoverage, startBoardHttp, startFakeDesktop, tempCockpit } from './helpers.ts';

test('Lead registration stops Spawner, schedules wind-down, handles next-shift handoff, and enforces completion + force-stop', async (t) => {
    const { root, directory } = tempCockpit(t, 'coverage-lead-');
    let clock = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => clock);
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    t.after(() => board.close());
    const token = 'a'.repeat(64);
    const windowId = '0f6e0913-4c00-4c0d-8824-86ba37b4358d';
    const [first, second] = seedConfirmedCoverage(board, windowId).shifts;

    const stopped: string[] = [];
    const actions: { action: string; input: Record<string, unknown> }[] = [];
    let windDownId = 1;
    await startFakeDesktop(t, root, async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        const payload = JSON.parse(text);
        actions.push(payload);
        if (payload.action === 'schedule.list') {
            res.end(
                JSON.stringify({
                    tasks: [
                        {
                            id: 'launcher-1',
                            enabled: false,
                            state: { lastSessionId: 'ses_spawner-1' },
                        },
                        { id: 'worker-cron-1', enabled: true, targetSessionId: 'ses_worker-1' },
                    ],
                }),
            );
        } else if (payload.action === 'schedule.create') {
            res.end(
                JSON.stringify({
                    task: { id: `wd-${windDownId++}`, enabled: true },
                    created: true,
                }),
            );
        } else if (payload.action === 'schedule.delete') {
            res.end(JSON.stringify({ deleted: true, tasks: [] }));
        } else if (payload.action === 'session.send') {
            res.end(JSON.stringify({ sessionId: payload.input.sessionId, promptDispatched: true }));
        }
    });

    const { port, origin } = await startBoardHttp(t, board, {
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
    const runTool = async (
        name: string,
        sessionID: string,
        input: Record<string, unknown> = {},
    ) => {
        const tool = tools.find((entry) => entry.name === name);
        assert.ok(tool);
        return JSON.parse(
            (await tool.execute(input, { sessionID, signal: AbortSignal.timeout(5000) })).content,
        );
    };

    // Before shift starts -> 409
    await assert.rejects(runTool('cpk_register_lead', 'ses_lead-1'), /No active coverage shift/);

    // Shift 1 starts -> register Lead without explicit shift_id
    clock = first.starts_at + 60_000;
    const reg = await runTool('cpk_register_lead', 'ses_lead-1');
    assert.equal(reg.shift_id, first.id);
    assert.equal(reg.lead_session_id, 'ses_lead-1');
    // Spawner stopped immediately, wind-down task scheduled targeting ses_lead-1
    assert.deepEqual(stopped, ['ses_spawner-1']);
    assert.ok(
        actions.some(
            (a) => a.action === 'schedule.create' && a.input.targetSessionId === 'ses_lead-1',
        ),
    );

    // Same Lead re-registering is idempotent; different chat is rejected (409)
    assert.equal((await runTool('cpk_register_lead', 'ses_lead-1')).shift_id, first.id);
    await assert.rejects(
        runTool('cpk_register_lead', 'ses_intruder'),
        /already has a registered Lead/,
    );

    // Register a worker on Shift 1
    await runTool('cpk_reset_cards', 'ses_lead-1');
    const { worker_id } = await runTool('cpk_register_worker', 'ses_lead-1', {
        worker_session_id: 'ses_worker-1',
        title: 'Alert watch',
    });

    // Shift 2 threshold crosses (device woke up next day): Lead 2 registers -> auto-winds-down Lead 1
    clock = second.starts_at + 60_000;
    const reg2 = await runTool('cpk_register_lead', 'ses_lead-2');
    assert.equal(reg2.shift_id, second.id);
    assert.ok(
        actions.some((a) => a.action === 'session.send' && a.input.sessionId === 'ses_lead-1'),
    );

    // Stale worker on Shift 1 is immediately blocked from card updates (SHIFT_ENDED),
    // but can still create a final On-Call report BEFORE wind-down completes!
    await assert.rejects(
        runTool('cpk_update_card', 'ses_worker-1', { worker_id, summary: 'Late' }),
        /SHIFT_ENDED/,
    );
    const finalReport = await runTool('cpk_create_ticket', 'ses_worker-1', {
        origin: 'on_call',
        title: 'Final finding',
        body_md: 'Saved during wind-down.',
        report_status: 'fyi',
    });
    assert.ok(finalReport.key);

    // Lead 1 calls cpk_complete_wind_down once even while Lead 2 is active
    const done = await runTool('cpk_complete_wind_down', 'ses_lead-1');
    assert.equal(done.shift_id, first.id);
    // Second call is hard-rejected, AND report writes from Shift 1 are now blocked!
    await assert.rejects(runTool('cpk_complete_wind_down', 'ses_lead-1'), /SHIFT_ENDED/);
    await assert.rejects(
        runTool('cpk_create_ticket', 'ses_worker-1', {
            origin: 'on_call',
            title: 'Too late',
            body_md: 'After completion.',
            report_status: 'fyi',
        }),
        /SHIFT_ENDED/,
    );
    await assert.rejects(
        runTool('cpk_create_ticket', 'ses_lead-1', {
            origin: 'on_call',
            title: 'Too late lead',
            body_md: 'After completion.',
            report_status: 'fyi',
        }),
        /SHIFT_ENDED/,
    );

    // Force-stop sweep stops Lead 1 + worker 1 and deletes worker-cron-1
    stopped.length = 0;
    const stoppedShifts = await sweepDueForceStops(
        board,
        directory,
        {
            async stop(id) {
                stopped.push(id);
            },
        },
        clock + 15_000,
    );
    assert.deepEqual(stoppedShifts, [first.id]);
    assert.deepEqual(stopped.sort(), ['ses_lead-1', 'ses_worker-1']);
    assert.ok(
        actions.some((a) => a.action === 'schedule.delete' && a.input.taskId === 'worker-cron-1'),
    );

    // Also verify 5-minute timeout sweep catches a Lead that never calls cpk_complete_wind_down
    stopped.length = 0;
    const endRes = await fetch(`${origin}/coverage/${windowId}/end-shift`, {
        method: 'POST',
        headers: {
            authorization: 'Bearer dashboard-fixture',
            'content-type': 'application/json',
        },
        body: JSON.stringify({ shift_id: second.id }),
    });
    assert.equal(endRes.status, 200);
    const swept = await sweepDueForceStops(
        board,
        directory,
        {
            async stop(id) {
                stopped.push(id);
            },
        },
        clock + WIND_DOWN_GRACE_MS + 1000,
    );
    assert.deepEqual(swept, [second.id]);
    assert.deepEqual(stopped, ['ses_lead-2']);
});
