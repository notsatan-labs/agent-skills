import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('only the dashboard can publish the current agent draft on an On-Call report', async (t) => {
    const board = openTaskBoard(':memory:');
    const server = createBoardServer(board, 'dashboard-fixture', undefined, 'reporting-fixture');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
        board.close();
    });
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const report = board.createReport({ title: 'A report', report_status: 'fyi' });
    const task = board.createTicket({ title: 'A private task' });
    const agentPath = `/agent/reports/${report.key}/comments`;
    const reviewPath = `/on-call/reports/${report.key}/comments`;
    function post(path: string, token: string, body: object, session = 'ses_reporter') {
        return fetch(origin + path, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${token}`,
                'content-type': 'application/json',
                'x-reporting-session': session,
            },
            body: JSON.stringify(body),
        });
    }
    const draft = await post(agentPath, 'reporting-fixture', { body_md: 'First finding.' });
    assert.equal(draft.status, 200);
    const saved = await draft.json();
    assert.deepEqual(saved, { comment_id: 1, pending: true });
    const first = board.getReport(report.key).comments[0];
    assert.equal(board.onCallSnapshot().tickets[0].approval_needed, true);
    const change = { comment_id: saved.comment_id, body_md: 'Updated finding.' };
    assert.equal((await post(agentPath, 'reporting-fixture', change, 'ses_other')).status, 403);
    assert.equal(
        (await post(`/agent/reports/${task.key}/comments`, 'reporting-fixture', change)).status,
        404,
    );
    assert.equal((await post(agentPath, 'reporting-fixture', change)).status, 200);
    const approve = {
        action: 'approve',
        comment_id: saved.comment_id,
        pending_token: first.pending_token,
    };
    assert.equal((await post(reviewPath, 'reporting-fixture', approve)).status, 403);
    assert.equal((await post(reviewPath, 'dashboard-fixture', approve)).status, 409);
    const current = board.getReport(report.key).comments[0];
    assert.equal(current.body_md, null);
    const posted = await post(reviewPath, 'dashboard-fixture', {
        ...approve,
        pending_token: current.pending_token,
    });
    assert.equal(posted.status, 200);
    const { comments } = await posted.json();
    assert.equal(comments[0].body_md, 'Updated finding.');
    assert.equal(comments[0].author, 'ses_reporter');
    assert.equal(comments[0].approved_by, 'human');
    assert.equal(board.onCallSnapshot().tickets[0].approval_needed, false);
    assert.deepEqual(board.getTicket(task.key).comments, []);
});
