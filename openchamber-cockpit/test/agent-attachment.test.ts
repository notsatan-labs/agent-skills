import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('a reporting credential can link its chat without reaching dashboard writes', async (t) => {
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
    const ticket = board.createTicket({ title: 'Manual follow-up', body_md: 'Saved material' });
    const before = board.getTicket(ticket.key);
    const send = (path: string, token: string, body: object, chat = 'ses_fixture') =>
        fetch(origin + path, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${token}`,
                'content-type': 'application/json',
                'x-reporting-session': chat,
            },
            body: JSON.stringify(body),
        });
    const route = '/agent/attach-chat';
    const input = { cpk: ticket.key, session_ref: 'ses_other_chat' };
    assert.equal((await send(route, 'dashboard-fixture', input)).status, 403);
    assert.equal(
        (await send('/tickets', 'reporting-fixture', { title: 'Unapproved write' })).status,
        403,
    );
    assert.equal((await send(route, 'reporting-fixture', input, 'invalid-chat')).status, 403);
    assert.deepEqual(board.getTicket(ticket.key), before);

    const linked = await send(route, 'reporting-fixture', input);
    assert.equal(linked.status, 200);
    assert.deepEqual(await linked.json(), { key: ticket.key, attached: true });
    const first = board.getTicket(ticket.key).sessions;
    assert.equal(first.length, 1);
    assert.equal(first[0].session_ref, 'ses_fixture');
    assert.equal(first[0].availability, 'available');
    assert.ok(Number.isSafeInteger(first[0].linked_at) && first[0].linked_at > 0);
    assert.deepEqual(await (await send(route, 'reporting-fixture', input)).json(), {
        key: ticket.key,
        attached: false,
    });
    const after = board.getTicket(ticket.key);
    assert.deepEqual(after.sessions, first);
    assert.equal(after.body_md, before.body_md);
    assert.equal(after.row_version, before.row_version);
    assert.equal(after.detail_revision, before.detail_revision + 1);
    assert.equal(after.activity.length, before.activity.length + 1);
});
