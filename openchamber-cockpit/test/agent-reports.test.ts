import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('reporting creates On-Call tickets and cannot edit personal work', async (t) => {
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
    function request(method: string, path: string, body?: object) {
        return fetch(origin + path, {
            method,
            headers: {
                authorization: 'Bearer reporting-fixture',
                'content-type': 'application/json',
                'x-reporting-session': 'ses_shift_test',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    }
    const personal = board.createTicket({ title: 'Personal follow-up' });
    const draft = board.draftComment(personal.key, 'ses_other_chat', { body_md: 'Private draft' });
    board.commentAction(personal.key, { action: 'post', body_md: 'Published comment' });
    const details = JSON.stringify(
        await (await request('GET', `/agent/tickets/${personal.key}`)).json(),
    );
    assert.match(details, /Published comment/);
    assert.doesNotMatch(details, /Private draft|pending_token/);
    assert.ok(draft.pending_token && !details.includes(draft.pending_token));
    const invalid = await request('POST', '/agent/reports', {
        title: 'Invalid observation',
        report_status: 'fyi',
        observation: { observed_at: 'yesterday' },
    });
    assert.equal(invalid.status, 400);
    const created = await request('POST', '/agent/reports', {
        title: 'Timed check recovered',
        body_md: 'The latest check completed.',
        report_status: 'fyi',
        bucket: 'attention',
        observation: { observed_at: 1798048800000, finding_key: 'check-recovery' },
        creator: 'ses_another_chat',
    });
    assert.equal(created.status, 201);
    const report = await created.json();
    assert.equal(report.key, 'CPK:2');
    assert.equal(report.bucket, 'backlog');
    assert.equal(report.creator, 'ses_shift_test');
    assert.deepEqual(report.observation, {
        observed_at: 1798048800000,
        finding_key: 'check-recovery',
        trigger_id: null,
    });
    assert.deepEqual(report, await (await request('GET', '/agent/tickets/CPK:2')).json());

    const update = {
        expected_detail_revision: report.detail_revision,
        changes: { bucket: 'attention' },
    };
    const attempted = await request('PATCH', `/agent/reports/${personal.key}`, update);
    assert.equal(attempted.status, 404);
    assert.equal(board.getTicket(personal.key).title, 'Personal follow-up');
    const updated = await request('PATCH', '/agent/reports/CPK:2', update);
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).bucket, 'attention');
    assert.equal((await request('PATCH', '/agent/reports/CPK:2', update)).status, 409);
});
