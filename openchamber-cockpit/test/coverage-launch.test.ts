import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBoardServer, startBoardService } from '../service/main.ts';
import { readReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';

async function listen(server: Server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return (server.address() as AddressInfo).port;
}

function close(server: Server) {
    return new Promise<void>((resolve) => server.close(() => resolve()));
}

test('coverage retries reconcile only their reserved shift and leave later shifts independent', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-launch-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    const path = join(directory, 'cockpit.sqlite');
    const headers = { authorization: 'Bearer dashboard', 'content-type': 'application/json' };
    const id = '75ec63bb-9f48-4cfa-a5ec-477d0d7b6b21';
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T08:00:00Z') });
    const input = {
        id,
        mode: 'business_hours',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        timezone: 'UTC',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    };
    const target = {
        projectId: 'openchamber:chats',
        model: 'sample/model',
        prompt: 'Read {{COCKPIT_PROMPTS_DIR}} for your launch instructions.',
    };
    const templates = join(directory, 'prompts');
    const rendered = join(directory, 'rendered-prompts');
    mkdirSync(templates);
    writeFileSync(join(templates, 'prompt-lead.md'), 'Watch {{SOURCE}}.');
    writeFileSync(join(templates, '.env'), 'SOURCE="Initial feed"\n');
    const chats = join(root, 'chats');
    const chatsStorageId = `path_${Buffer.from(chats.replaceAll('\\', '/')).toString('base64url')}`;
    const config = join(directory, 'coverage-launcher.json');
    writeFileSync(config, JSON.stringify(target));

    let board = openTaskBoard(path);
    const legacy = board.reserveCoverage('60e4175a-9c4b-4fce-9817-4e802650a15b', input, {
        projectId: 'path_legacy',
        model: target.model,
        promptDigest: 'a'.repeat(64),
    });
    const preview = createBoardServer(board, 'dashboard', directory, 'reporter');
    const previewOrigin = `http://127.0.0.1:${await listen(preview)}`;
    try {
        const setup = await fetch(`${previewOrigin}/coverage/pending`, { headers });
        assert.deepEqual(await setup.json(), {
            window: null,
            previous: null,
            cancellations: [],
            edits: [],
            can_schedule: false,
        });
        const rejected = await fetch(`${previewOrigin}/coverage`, {
            method: 'POST',
            headers,
            body: JSON.stringify(input),
        });
        assert.equal(rejected.status, 503);
        assert.equal((await fetch(`${previewOrigin}/coverage/${id}`, { headers })).status, 404);
    } finally {
        await close(preview);
    }
    let service = startBoardService(directory, 0, 'dashboard');
    await once(service, 'listening');
    let origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    let hideReadback = true;
    let rejectCreate = true;
    let firstTask: object | undefined;
    let secondTask: object | undefined;
    const actions: string[] = [];
    const desktop = createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        if (request.url === '/api/guests/cockpit/service/request') {
            const health = await fetch(`${origin}/health`, { headers });
            response.end(JSON.stringify({ status: health.status, body: await health.text() }));
            return;
        }
        if (
            request.method === 'GET' &&
            request.url === `/api/projects/${chatsStorageId}/identity`
        ) {
            response.end(
                JSON.stringify({ projectId: chatsStorageId, identity: null, sharedWith: [] }),
            );
            return;
        }
        assert.equal(request.url, '/api/openchamber/control');
        const { action, input: native } = JSON.parse(Buffer.concat(chunks).toString());
        if (action === 'projects.list') {
            response.end(
                JSON.stringify({
                    projects: [{ id: target.projectId, path: chats, label: 'Chats' }],
                }),
            );
            return;
        }
        actions.push(action);
        assert.equal(native.projectId, target.projectId);
        if (action === 'schedule.create') {
            assert.equal(native.prompt, `Read ${rendered} for your launch instructions.`);
            assert.equal(
                readFileSync(join(rendered, 'prompt-lead.md'), 'utf8'),
                'Watch Updated feed.\n',
            );
            assert.equal(native.model, target.model);
            const occurrence = Number(native.name.split(':').at(-1));
            const saved = board.getCoverage(id).shifts[occurrence - 1];
            assert.ok(saved.attempted_at);
            if (rejectCreate) {
                response.writeHead(404);
                response.end(JSON.stringify({ error: 'Project not found' }));
                return;
            }
            const task = {
                id: `fixture-native-task-${occurrence}`,
                name: native.name,
                enabled: true,
                schedule: { kind: 'once', date: native.once, time: native.time, timezone: 'UTC' },
                execution: { prompt: native.prompt, providerID: 'sample', modelID: 'model' },
                state: { nextRunAt: saved.starts_at },
            };
            if (occurrence === 1) {
                firstTask = task;
                request.socket.destroy();
            } else {
                secondTask = task;
                response.end(JSON.stringify({ task, created: true }));
            }
            return;
        }
        assert.equal(action, 'schedule.list');
        const tasks = [secondTask, hideReadback ? undefined : firstTask].filter(Boolean);
        response.end(JSON.stringify({ tasks }));
    });
    const port = await listen(desktop);
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ desktopLocalPort: port }));
    t.after(async () => {
        await Promise.all([close(service), close(desktop)]);
        board.close();
        rmSync(root, { recursive: true, force: true });
    });
    function save(authorization = headers.authorization) {
        return fetch(`${origin}/coverage`, {
            method: 'POST',
            headers: { ...headers, authorization },
            body: JSON.stringify(input),
        });
    }
    function arm(occurrence = 1) {
        return fetch(`${origin}/coverage/${id}/shifts/${occurrence}`, { method: 'POST', headers });
    }
    async function pending() {
        const result = await fetch(`${origin}/coverage/pending`, { headers });
        assert.equal(result.status, 200);
        return (await result.json()).window;
    }
    assert.equal(await pending(), null);
    assert.equal(
        (await (await fetch(`${origin}/coverage/pending`, { headers })).json()).can_schedule,
        true,
    );
    const legacyLookup = await fetch(`${origin}/coverage/${legacy.id}`, { headers });
    assert.equal(legacyLookup.status, 200);
    assert.equal((await legacyLookup.json()).can_schedule, false);
    const { token } = readReportingAddress(reportingFile(directory));
    assert.equal((await save(`Bearer ${token}`)).status, 403);
    assert.equal((await save()).status, 200);
    assert.equal((await pending()).id, id);
    assert.deepEqual(actions, []);
    writeFileSync(join(templates, '.env'), 'SOURCE="Updated feed"\n');
    assert.equal((await arm()).status, 404);
    assert.equal(board.getCoverage(id).shifts[0].attempted_at, null);
    assert.ok(board.getCoverage(id).shifts[0].rejected_at);
    rejectCreate = false;
    assert.equal((await arm()).status, 503);
    const unconfirmed = await (await fetch(`${origin}/coverage/${id}`, { headers })).json();
    assert.equal(unconfirmed.shifts[0].native_task_id, null);
    assert.deepEqual(actions, ['schedule.create', 'schedule.create', 'schedule.list']);
    writeFileSync(config, JSON.stringify({ ...target, prompt: 'different instructions' }));
    assert.equal((await arm(2)).status, 409);
    assert.deepEqual(actions, ['schedule.create', 'schedule.create', 'schedule.list']);
    writeFileSync(config, JSON.stringify(target));
    assert.equal((await arm(2)).status, 200);
    assert.equal(board.getCoverage(id).shifts[1].native_task_id, 'fixture-native-task-2');

    await close(service);
    board.close();
    t.mock.timers.setTime(Date.parse('2027-01-02T01:00:00Z'));
    board = openTaskBoard(path);
    service = createBoardServer(board, 'dashboard', directory, 'reporter');
    origin = `http://127.0.0.1:${await listen(service)}`;
    hideReadback = false;
    unlinkSync(config);
    const stored = await pending();
    assert.equal(stored.id, id);
    assert.ok(stored.shifts[0].attempted_at);
    assert.equal(stored.shifts[0].native_task_id, null);
    const due = unconfirmed.shifts[0].starts_at;
    Object.assign(firstTask ?? {}, {
        enabled: false,
        state: { lastScheduledFor: due, lastRunAt: due + 1000 },
    });
    const recovered = await arm();
    assert.equal(recovered.status, 200);
    const saved = await recovered.json();
    assert.equal(saved.shifts[0].native_task_id, 'fixture-native-task-1');
    assert.equal(saved.shifts[0].last_scheduled_for, due);
    assert.equal(saved.shifts[0].next_run_at, null);
    assert.equal((await arm()).status, 200);
    assert.equal(await pending(), null);
    assert.deepEqual(actions, [
        'schedule.create',
        'schedule.create',
        'schedule.list',
        'schedule.create',
        'schedule.list',
        'schedule.list',
    ]);

    await close(service);
    service = startBoardService(directory, 0, 'dashboard');
    await once(service, 'listening');
    origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    const setup = await fetch(`${origin}/coverage/pending`, { headers });
    assert.equal((await setup.json()).can_schedule, true);
});
