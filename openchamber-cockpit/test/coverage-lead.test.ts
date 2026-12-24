import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { reportTools } from '../agent/report-tools.ts';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { createBoardServer } from '../service/main.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('a scheduled Lead registers only its verified chat and exact retries are safe', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'coverage-lead-'));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    let clock = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => clock);
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    const token = 'a'.repeat(64);
    const projectId = 'openchamber:chats';
    const window = board.reserveCoverage(
        '0f6e0913-4c00-4c0d-8824-86ba37b4358d',
        {
            mode: 'continuous',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-01',
            ends_at_time: '17:00',
        },
        { projectId, model: 'fixture/model', promptDigest: launcherPromptDigest('hi') },
    );
    const shift = window.shifts[0];
    const occurrence = {
        taskId: 'owned-launcher',
        projectId,
        name: shift.launcher_name,
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('hi'),
        startsAt: shift.starts_at,
        sessionId: 'ses_scheduled-lead',
    };
    let lookups = 0;
    const service = createBoardServer(board, 'dashboard-fixture', directory, token, {
        async verifyLead(candidate) {
            lookups++;
            return Object.entries(occurrence).every(
                ([key, value]) => candidate[key as keyof typeof candidate] === value,
            );
        },
    });
    const productionDefault = createBoardServer(board, 'dashboard-fixture', directory, token);
    board.claimCoverageLauncher(shift.id);
    board.confirmCoverageLauncher(shift.id, {
        taskId: occurrence.taskId,
        nextRunAt: shift.starts_at,
    });
    productionDefault.listen(0, '127.0.0.1');
    service.listen(0, '127.0.0.1');
    await Promise.all([once(service, 'listening'), once(productionDefault, 'listening')]);
    const port = (service.address() as AddressInfo).port;
    const origin = `http://127.0.0.1:${port}`;
    const reporting = reportingFile(directory);
    publishReportingAddress(reporting, port, token);
    t.after(async () => {
        await Promise.all(
            [service, productionDefault].map(
                (server) => new Promise<void>((done) => server.close(() => done())),
            ),
        );
        board.close();
        rmSync(root, { recursive: true, force: true });
    });
    const register = (session: string, authorization = `Bearer ${token}`, address = origin) =>
        fetch(`${address}/agent/coverage/register-lead`, {
            method: 'POST',
            headers: {
                authorization,
                'content-type': 'application/json',
                'x-reporting-session': session,
            },
            body: JSON.stringify({ shift_id: shift.id }),
        });
    assert.equal((await register('ses_scheduled-lead', 'Bearer dashboard-fixture')).status, 403);
    assert.equal((await register('ses_scheduled-lead')).status, 409);
    assert.equal(lookups, 0);
    clock = shift.starts_at + 60_000;
    const unsupported = `http://127.0.0.1:${(productionDefault.address() as AddressInfo).port}`;
    assert.equal((await register('ses_scheduled-lead', undefined, unsupported)).status, 503);
    assert.equal(board.leadCandidate(shift.id, 'ses_scheduled-lead').lead_session_id, null);
    assert.equal((await register('ses_other')).status, 409);
    assert.equal((await register('ses_manual-rerun')).status, 409);
    occurrence.startsAt -= 60_000;
    assert.equal((await register('ses_scheduled-lead')).status, 409);
    occurrence.startsAt = shift.starts_at;
    const tool = reportTools(reporting).find(({ name }) => name === 'cpk_register_lead');
    assert.ok(tool);
    const result = await tool.execute(
        { shift_id: shift.id },
        {
            sessionID: 'ses_scheduled-lead',
            signal: new AbortController().signal,
        },
    );
    assert.deepEqual(JSON.parse(result.content), {
        shift_id: shift.id,
        lead_session_id: 'ses_scheduled-lead',
        registered_at: clock,
    });
    assert.equal(lookups, 4);
    assert.equal((await register('ses_other')).status, 409);
    clock = shift.ends_at + 60_000;
    assert.equal((await register('ses_scheduled-lead')).status, 200);
    assert.equal(lookups, 4);
});
