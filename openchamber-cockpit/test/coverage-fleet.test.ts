import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { reportTools } from '../agent/tools.ts';
import type { FleetSnapshot } from '../contracts.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { seedConfirmedCoverage, startBoardHttp, tempCockpit } from './helpers.ts';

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
