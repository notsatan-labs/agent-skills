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

test('an incoming Lead resets its stack once and late reports cannot change the new cards', (t) => {
    const { board, first, second, advanceTo } = fleetFixture(t);
    assert.equal(board.resetFleetCards('ses_lead-one', first.id), first.id);
    const previous = board.registerFleetWorker(
        'ses_lead-one',
        'ses_worker-one',
        'First worker',
        first.id,
    );
    assert.throws(
        () => board.updateFleetWorker('ses_other', previous, { summary: 'Wrong actor' }),
        { status: 403 },
    );
    assert.equal(board.registerFleetAutomation('ses_worker-one', previous, 'poll', 'Poll'), 'poll');
    board.reportFleetAutomation('ses_worker-one', previous, 'poll', 'succeeded');
    const okAt = first.starts_at + 60_000;
    advanceTo(okAt + 60_000);
    board.reportFleetAutomation('ses_worker-one', previous, 'poll', 'failed', 'Unavailable');
    assert.equal(board.fleetSnapshot().workers[0].automations[0].last_success_at, okAt);

    advanceTo(first.ends_at + 60_000);
    assert.equal(board.fleetSnapshot().off_shift, true);
    advanceTo(second.starts_at + 60_000);
    board.registerCoverageLead(second.id, 'launcher-2', 'ses_lead-two');
    assert.equal(board.resetFleetCards('ses_lead-two'), second.id);
    const incoming = board.registerFleetWorker('ses_lead-two', 'ses_worker-two', 'Current worker');
    const snapshot = board.fleetSnapshot();
    assert.throws(
        () =>
            board.updateFleetWorker('ses_worker-one', previous, {
                summary: 'Done',
                status: 'finished',
            }),
        /SHIFT_ENDED/,
    );
    assert.throws(
        () => board.reportFleetAutomation('ses_worker-one', previous, 'poll', 'succeeded'),
        /SHIFT_ENDED/,
    );
    assert.deepEqual(board.fleetSnapshot(), snapshot);
    assert.equal(snapshot.workers[0].id, incoming);
});

test('reporting tools scope worker writes and expose cards to the dashboard', async (t) => {
    const { board, first } = fleetFixture(t);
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
    await assert.rejects(
        act('cpk_update_card', 'ses_other', { worker_id, status: 'finished' }),
        /cannot update/,
    );
    await act('cpk_update_card', 'ses_worker-one', {
        worker_id,
        status: 'sleeping',
        summary: 'Watching the queue',
    });
    await act('cpk_register_automation', 'ses_worker-one', {
        worker_id,
        automation_id: 'poll',
        label: 'Poll',
    });
    await act('cpk_report_automation_run', 'ses_worker-one', {
        worker_id,
        automation_id: 'poll',
        status: 'succeeded',
    });

    assert.equal(
        (
            await fetch(`${origin}/on-call/workers`, {
                headers: { authorization: `Bearer ${token}` },
            })
        ).status,
        403,
    );
    const cards: FleetSnapshot = await (
        await fetch(`${origin}/on-call/workers`, {
            headers: { authorization: 'Bearer dashboard-fixture' },
        })
    ).json();
    assert.equal(cards.workers[0].status, 'sleeping');
    assert.equal(cards.workers[0].automations[0].outcome, 'succeeded');
    await act('cpk_remove_worker_card', 'ses_lead-one', { worker_id });
    assert.deepEqual(board.fleetSnapshot().workers, []);
});
