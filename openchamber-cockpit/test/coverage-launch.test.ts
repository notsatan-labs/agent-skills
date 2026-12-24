import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { startBoardService } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { closeServer, defer, startBoardHttp, startFakeDesktop, tempCockpit } from './helpers.ts';

test('coverage launch unclaims rejected writes and reconciles lost replies by readback after restart', async (t) => {
    const { root, directory, dbPath } = tempCockpit(t, 'coverage-launch-');
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T08:00:00Z') });
    const id = '75ec63bb-9f48-4cfa-a5ec-477d0d7b6b21';
    const input = {
        id,
        mode: 'business_hours',
        date_range: true,
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        timezone: 'UTC',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    };
    writeFileSync(
        join(directory, 'coverage-launcher.json'),
        JSON.stringify({ projectId: 'openchamber:chats', model: 'sample/model', prompt: 'Go.' }),
    );

    let rejectCreate = true;
    let hideReadback = true;
    let firstTask: object | undefined;
    let creates = 0;
    await startFakeDesktop(t, root, async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const { action, input: native } = JSON.parse(body);
        if (action === 'schedule.create') {
            creates++;
            if (rejectCreate) {
                res.writeHead(404);
                res.end(JSON.stringify({ error: 'Project not found' }));
                return;
            }
            firstTask = {
                id: 'fixture-native-task-1',
                name: native.name,
                enabled: true,
                schedule: { kind: 'once', date: native.once, time: native.time, timezone: 'UTC' },
                execution: { prompt: native.prompt, providerID: 'sample', modelID: 'model' },
                state: { nextRunAt: Date.parse(`${native.once}T${native.time}:00Z`) },
            };
            req.socket.destroy();
            return;
        }
        res.end(JSON.stringify({ tasks: hideReadback ? [] : [firstTask] }));
    });

    const service = startBoardService(directory, 0, 'dashboard');
    defer(t, () => closeServer(service));
    await once(service, 'listening');
    const addr = service.address();
    assert.ok(addr && typeof addr !== 'string');
    const headers = { authorization: 'Bearer dashboard', 'content-type': 'application/json' };
    let origin = `http://127.0.0.1:${addr.port}`;

    assert.equal(
        (
            await fetch(`${origin}/coverage`, {
                method: 'POST',
                headers,
                body: JSON.stringify(input),
            })
        ).status,
        200,
    );
    assert.equal(
        (await fetch(`${origin}/coverage/${id}/shifts/1`, { method: 'POST', headers })).status,
        404,
    );

    rejectCreate = false;
    assert.equal(
        (await fetch(`${origin}/coverage/${id}/shifts/1`, { method: 'POST', headers })).status,
        503,
    );
    assert.equal(creates, 2);

    await closeServer(service);
    const board = openTaskBoard(dbPath);
    defer(t, () => board.close());
    const restarted = await startBoardHttp(t, board, { token: 'dashboard', directory });
    origin = restarted.origin;
    hideReadback = false;
    const recovered = await fetch(`${origin}/coverage/${id}/shifts/1`, { method: 'POST', headers });
    assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).shifts[0].native_task_id, 'fixture-native-task-1');
    assert.equal(creates, 2);
});
