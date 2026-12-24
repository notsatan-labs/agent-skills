import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { reportTools } from '../agent/report-tools.ts';
import type { FleetSnapshot } from '../contracts.ts';
import { createBoardServer } from '../service/main.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';

function fixture(t: TestContext) {
    let clock = Date.parse('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    t.after(() => board.close());
    const window = board.reserveCoverage(
        '435f6546-3ccb-4c56-ae57-bd8bef48a92d',
        {
            mode: 'business_hours',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-02',
            ends_at_time: '17:00',
        },
        { projectId: 'openchamber:chats', model: 'fixture/model', promptDigest: '1'.repeat(64) },
    );
    const [first, second] = window.shifts;
    for (const shift of window.shifts) {
        const native = `launcher-${shift.occurrence}`;
        board.claimCoverageLauncher(shift.id);
        board.confirmCoverageLauncher(shift.id, { taskId: native, nextRunAt: shift.starts_at });
    }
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

test('an incoming Lead resets its stack once and late reports cannot change the new cards', (t) => {
    const { board, first, second, advanceTo } = fixture(t);
    assert.equal(board.resetFleetCards('ses_lead-one', first.id), first.id);
    const previous = board.registerFleetWorker(
        'ses_lead-one',
        'ses_worker-one',
        'First worker',
        first.id,
    );
    assert.equal(board.resetFleetCards('ses_lead-one', first.id), first.id);
    assert.deepEqual(
        board.fleetSnapshot().workers.map(({ id }) => id),
        [previous],
    );
    assert.throws(
        () => board.updateFleetWorker('ses_other', previous, { summary: 'Wrong actor' }),
        { status: 403 },
    );
    assert.equal(board.registerFleetAutomation('ses_worker-one', previous, 'poll', 'Poll'), 'poll');
    assert.equal(board.fleetSnapshot().workers[0].automations[0].outcome, null);
    assert.throws(() => board.reportFleetAutomation('ses_other', previous, 'poll', 'succeeded'), {
        status: 403,
    });
    board.reportFleetAutomation('ses_worker-one', previous, 'poll', 'succeeded');
    const successfulRun = first.starts_at + 60_000;
    advanceTo(successfulRun + 60_000);
    board.reportFleetAutomation('ses_worker-one', previous, 'poll', 'failed', 'Unavailable');
    const outcome = board.fleetSnapshot().workers[0].automations[0];
    assert.equal(outcome.outcome, 'failed');
    assert.equal(outcome.last_success_at, successfulRun);
    assert.equal(outcome.last_run_at, successfulRun + 60_000);
    const hidden = board.registerFleetWorker(
        'ses_lead-one',
        'ses_hidden',
        'Hidden worker',
        first.id,
    );
    assert.throws(() => board.removeFleetWorker('ses_hidden', hidden), { status: 403 });
    assert.equal(board.removeFleetWorker('ses_lead-one', hidden), hidden);
    assert.throws(
        () => board.registerFleetWorker('ses_lead-one', 'ses_hidden', 'Hidden worker', first.id),
        { status: 409 },
    );

    advanceTo(first.ends_at + 60_000);
    assert.equal(board.fleetSnapshot().off_shift, true);
    assert.deepEqual(
        board.fleetSnapshot().workers.map(({ id }) => id),
        [previous],
    );
    advanceTo(second.starts_at + 60_000);
    board.registerCoverageLead(second.id, 'launcher-2', 'ses_lead-two');
    assert.equal(board.fleetSnapshot().off_shift, true);
    assert.equal(board.resetFleetCards('ses_lead-two'), second.id);
    const incoming = board.registerFleetWorker('ses_lead-two', 'ses_worker-two', 'Current worker');
    const incomingStack = board.fleetSnapshot();
    assert.equal(board.resetFleetCards('ses_lead-one', first.id), first.id);
    board.updateFleetWorker('ses_worker-one', previous, {
        summary: 'Finished the old shift',
        status: 'finished',
    });
    board.reportFleetAutomation('ses_worker-one', previous, 'poll', 'succeeded');
    assert.throws(
        () => board.updateFleetWorker('ses_worker-one', previous, { status: 'running' }),
        { status: 409 },
    );
    assert.equal(incomingStack.off_shift, false);
    assert.equal(incomingStack.workers[0].id, incoming);
    assert.deepEqual(incomingStack.workers[0].automations, []);
    assert.deepEqual(board.fleetSnapshot(), incomingStack);
});

test('reporting tools scope worker writes and expose the latest cards to the dashboard', async (t) => {
    const { board, first } = fixture(t);
    const directory = mkdtempSync(join(tmpdir(), 'coverage-fleet-'));
    const token = 'b'.repeat(64);
    const service = createBoardServer(board, 'dashboard-fixture', directory, token);
    service.listen(0, '127.0.0.1');
    t.after(async () => {
        await new Promise<void>((resolve) => service.close(() => resolve()));
        rmSync(directory, { recursive: true, force: true });
    });
    await once(service, 'listening');
    const { port } = service.address() as AddressInfo;
    const file = reportingFile(directory);
    publishReportingAddress(file, port, token);
    const tools = reportTools(file);
    const lead = 'ses_lead-one';
    const worker = 'ses_worker-one';
    const act = async (name: string, sessionID: string, input: Record<string, unknown>) => {
        const tool = tools.find((tool) => tool.name === name);
        assert.ok(tool, `Missing tool: ${name}`);
        const result = await tool.execute(input, { sessionID, signal: AbortSignal.timeout(5000) });
        return JSON.parse(result.content);
    };
    assert.deepEqual(await act('cpk_reset_cards', lead, {}), { shift_id: first.id });
    const { worker_id } = await act('cpk_register_worker', lead, {
        worker_session_id: worker,
        title: 'Queue watch',
    });
    await assert.rejects(
        act('cpk_update_card', 'ses_other', { worker_id, status: 'finished' }),
        /cannot update/,
    );
    await act('cpk_update_card', worker, {
        worker_id,
        status: 'sleeping',
        summary: 'Watching the queue',
    });
    await act('cpk_register_automation', worker, {
        worker_id,
        automation_id: 'poll',
        label: 'Poll',
    });
    await act('cpk_report_automation_run', worker, {
        worker_id,
        automation_id: 'poll',
        status: 'succeeded',
    });
    const url = `http://127.0.0.1:${port}/on-call/workers`;
    assert.equal((await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status, 403);
    const response = await fetch(url, { headers: { authorization: 'Bearer dashboard-fixture' } });
    assert.equal(response.status, 200);
    const cards: FleetSnapshot = await response.json();
    assert.equal(cards.workers[0].worker_session_id, worker);
    assert.equal(cards.workers[0].summary, 'Watching the queue');
    assert.equal(cards.workers[0].status, 'sleeping');
    assert.equal(cards.workers[0].automations[0].outcome, 'succeeded');
    assert.deepEqual(await act('cpk_remove_worker_card', lead, { worker_id }), { worker_id });
    assert.deepEqual(board.fleetSnapshot().workers, []);
});
