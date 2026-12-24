import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { startBoardService } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';
import {
    closeBoard,
    closeServer,
    defer,
    seedConfirmedCoverage,
    startFakeDesktop,
    tempCockpit,
} from './helpers.ts';

const scheduledEnd = Date.parse('2027-01-01T17:00Z');
const requestedAt = Date.parse('2027-01-01T13:40Z');

for (const [scenario, outcome, cancelWindow] of [
    ['accepted', 'accepted', false],
    ['unconfirmed', 'unconfirmed', false],
    ['cancel-failed', 'failed', true],
] as const) {
    test(`one-shot wind-down keeps ${scenario} durable across restart`, async (t) => {
        const { root, directory, dbPath } = tempCockpit(t, 'wind-down-');
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T08:00Z') });
        let board = openTaskBoard(dbPath);
        defer(t, () => closeBoard(board));
        const id = '54cf42d3-fda0-4ddf-b2aa-b31b3b098418';
        const [first, next] = seedConfirmedCoverage(board, id).shifts;
        t.mock.timers.setTime(requestedAt);
        const lead = 'ses_fixture-lead';
        board.registerCoverageLead(first.id, 'launcher-1', lead);
        board.resetFleetCards(lead, first.id);
        board.registerFleetWorker(lead, 'ses_fixture-worker', 'Fixture worker');

        const sends: unknown[] = [];
        await startFakeDesktop(t, root, async (req, res) => {
            let text = '';
            for await (const chunk of req) text += chunk;
            sends.push(JSON.parse(text));
            if (outcome === 'unconfirmed') req.socket.destroy();
            else
                res.end(
                    JSON.stringify({
                        sessionId: lead,
                        promptDispatched: outcome === 'accepted',
                        dispatchedAsCommand: false,
                    }),
                );
        });

        async function boot() {
            const service = startBoardService(directory, 0, 'dashboard-fixture');
            await once(service, 'listening');
            const port = (service.address() as AddressInfo).port;
            return { service, origin: `http://127.0.0.1:${port}` };
        }
        let running = await boot();
        defer(t, () => closeServer(running.service));

        const headers = {
            authorization: 'Bearer dashboard-fixture',
            'content-type': 'application/json',
        };
        const windDown = (method: 'GET' | 'POST') =>
            fetch(`${running.origin}/coverage/${id}/shifts/${first.id}/wind-down`, {
                method,
                headers,
                body: method === 'POST' ? JSON.stringify({ expected_revision: 1 }) : undefined,
            });
        const cancel = () =>
            fetch(`${running.origin}/coverage/${id}/cancel`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ expected_revision: 1, active_shift_id: first.id }),
            });

        const replies = await Promise.all(
            cancelWindow ? [cancel(), cancel()] : [windDown('POST'), windDown('POST')],
        );
        assert.ok(replies.every((r) => r.ok));
        assert.equal(sends.length, 1);

        await closeServer(running.service);
        board.close();
        board = openTaskBoard(dbPath);
        running = await boot();

        const saved = await (await windDown('GET')).json();
        assert.deepEqual(saved, {
            shift_id: first.id,
            requested_at: requestedAt,
            delivery: outcome,
        });
        assert.equal(
            board.coverageDisplay().window?.shifts[0].ends_at,
            outcome === 'accepted' ? requestedAt : scheduledEnd,
        );
        assert.equal(board.fleetSnapshot().off_shift, outcome === 'accepted');

        if (cancelWindow) {
            const premature = await fetch(
                `${running.origin}/coverage/${id}/shifts/${next.occurrence}/disable`,
                { method: 'POST', headers },
            );
            assert.equal(premature.status, 409);
            t.mock.timers.setTime(scheduledEnd);
            board.reserveCancellation(id, 1);
            assert.equal(board.cancellationAwaitingWindDown(id, 1), false);
        }
    });
}
