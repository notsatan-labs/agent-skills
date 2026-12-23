import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('coverage verifies Desktop identity, accepts a port override, and rediscovers a moved listener', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-desktop-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    const board = openTaskBoard(':memory:');
    const server = createBoardServer(board, 'dashboard-fixture', directory);
    const activeServers: Server[] = [];
    t.after(async () => {
        await Promise.all(
            activeServers.map(
                (active) => new Promise<void>((resolve) => active.close(() => resolve())),
            ),
        );
        board.close();
        rmSync(root, { recursive: true, force: true });
    });
    async function listen(active: Server) {
        activeServers.push(active);
        active.listen(0, '127.0.0.1');
        await once(active, 'listening');
        return (active.address() as AddressInfo).port;
    }
    const origin = `http://127.0.0.1:${await listen(server)}`;
    const headers = { authorization: 'Bearer dashboard-fixture' };
    const health = await (await fetch(`${origin}/health`, { headers })).json();
    async function scheduler() {
        return fetch(`${origin}/coverage/native`, { headers });
    }
    let wrongControls = 0;
    const wrong = await listen(
        createServer((req, res) => {
            if (req.url === '/api/openchamber/control') wrongControls++;
            res.end(
                JSON.stringify({
                    status: 200,
                    body: JSON.stringify({ ok: true, instance_id: 'another-service' }),
                }),
            );
        }),
    );
    const settings = join(root, 'settings.json');
    writeFileSync(settings, JSON.stringify({ desktopLocalPort: wrong }));
    assert.equal((await scheduler()).status, 503);
    assert.equal(wrongControls, 0);

    const actions: unknown[] = [];
    let closeAfterProbe = false;
    const right = await listen(
        createServer(async (req, res) => {
            let text = '';
            for await (const chunk of req) text += chunk;
            actions.push([req.url, JSON.parse(text)]);
            if (req.url === '/api/guests/cockpit/service/request') {
                if (closeAfterProbe) res.setHeader('Connection', 'close');
                res.end(JSON.stringify({ status: 200, body: JSON.stringify(health) }));
            } else {
                res.end(
                    JSON.stringify({
                        enabledScheduledTasksCount: 0,
                        runningScheduledTasksCount: 0,
                    }),
                );
            }
        }),
    );
    const override = join(directory, 'desktop-control.json');
    writeFileSync(override, JSON.stringify({ port: right }));
    assert.deepEqual(await (await scheduler()).json(), { available: true });
    assert.deepEqual(actions, [
        ['/api/guests/cockpit/service/request', { method: 'GET', path: '/health' }],
        ['/api/openchamber/control', { action: 'schedule.status', input: {} }],
    ]);
    rmSync(override);
    const former = await listen(
        createServer((req) => {
            writeFileSync(settings, JSON.stringify({ desktopLocalPort: right }));
            req.socket.destroy();
        }),
    );
    writeFileSync(settings, JSON.stringify({ desktopLocalPort: former }));
    assert.deepEqual(await (await scheduler()).json(), { available: true });
    assert.equal(actions.length, 4);
    closeAfterProbe = true;
    assert.equal((await scheduler()).status, 503);
    assert.equal(actions.length, 5);
});
