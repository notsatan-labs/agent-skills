import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { reportTools } from '../agent/report-tools.ts';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { createBoardServer } from '../service/main.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';

const projectId = 'openchamber:chats';
const coverage = {
    id: '6bc6c3a1-4543-4c51-8d45-c1da74213f34',
    mode: 'continuous',
    date_range: true,
    timezone: 'UTC',
    starts_on: '2027-01-01',
    starts_at_time: '09:00',
    ends_on: '2027-01-01',
    ends_at_time: '17:00',
};

function fixture(t: TestContext) {
    const directory = mkdtempSync(join(tmpdir(), 'cockpit-prompts-'));
    const source = join(directory, 'prompts');
    const output = join(directory, 'rendered-prompts');
    mkdirSync(source);
    const write = (name: string, text: string) =>
        writeFileSync(join(source, name), text, { mode: 0o600 });
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    return { directory, source, output, write };
}

function close(server: Server) {
    return new Promise<void>((resolve) => server.close(() => resolve()));
}

test('the installed bundle replaces prompt drafts on each startup', async (t) => {
    const { directory, source, output, write } = fixture(t);
    const bundle = join(directory, 'service.mjs');
    copyFileSync(new URL('../service/main.js', import.meta.url), bundle);
    const serviceDirectory = new URL('../service/', import.meta.url);
    for (const file of readdirSync(serviceDirectory).filter((name) => name.endsWith('.sql')))
        copyFileSync(new URL(file, serviceDirectory), join(directory, file));
    const { startBoardService }: Pick<typeof import('../service/main.ts'), 'startBoardService'> =
        await import(pathToFileURL(bundle).href);
    const originalAlertSource = process.env.ALERT_SOURCE;
    write('prompt-worker.md', 'Check the assigned source.\n');
    write('prompt-worker-alerts.md', 'Read {{ALERT_SOURCE}}.\n');
    write('prompt-worker-logs.md', 'Read {{LOG_SOURCE}}.\n');
    write('.env', 'ALERT_SOURCE="Feed #001"\nLOG_SOURCE=00123\n');
    async function startAndRead() {
        const server = startBoardService(directory, 0, 'dashboard');
        try {
            await once(server, 'listening');
            return readFileSync(join(output, 'prompt-worker-alerts.md'), 'utf8');
        } finally {
            await close(server);
        }
    }

    assert.equal(await startAndRead(), 'Check the assigned source.\n\nRead Feed #001.\n');
    write('.env', 'ALERT_SOURCE="$& $HOME {{LOG_SOURCE}}"\nLOG_SOURCE=00123\n');
    assert.equal(
        await startAndRead(),
        'Check the assigned source.\n\nRead $& $HOME {{LOG_SOURCE}}.\n',
    );
    assert.equal(
        readFileSync(join(output, 'prompt-worker-logs.md'), 'utf8'),
        'Check the assigned source.\n\nRead 00123.\n',
    );
    assert.equal(process.env.ALERT_SOURCE, originalAlertSource);
    assert.equal(
        readFileSync(join(source, 'prompt-worker-alerts.md'), 'utf8'),
        'Read {{ALERT_SOURCE}}.\n',
    );
    assert.throws(() => readFileSync(join(output, 'prompt-worker.md')), { code: 'ENOENT' });
});

test('a new coverage reservation refreshes prompts and does not use stale output', async (t) => {
    const { directory, output, write } = fixture(t);
    const board = openTaskBoard(':memory:', { now: () => new Date('2027-01-01T08:00Z') });
    const service = createBoardServer(board, 'dashboard', directory, undefined, {
        allowCoverageWrites: true,
    });
    service.listen(0, '127.0.0.1');
    await once(service, 'listening');
    t.after(async () => {
        await close(service);
        board.close();
    });
    write('prompt-lead.md', 'Watch {{SOURCE}}.');
    write('.env', 'SOURCE="First feed"\n');
    writeFileSync(
        join(directory, 'coverage-launcher.json'),
        JSON.stringify({
            projectId,
            model: 'fixture/model',
            prompt: 'Read the prepared prompt in {{COCKPIT_PROMPTS_DIR}}.',
        }),
    );
    const origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    const reserve = (input: object) =>
        fetch(`${origin}/coverage`, {
            method: 'POST',
            headers: { authorization: 'Bearer dashboard', 'content-type': 'application/json' },
            body: JSON.stringify(input),
        });
    assert.equal((await reserve(coverage)).status, 200);
    assert.equal(readFileSync(join(output, 'prompt-lead.md'), 'utf8'), 'Watch First feed.\n');
    assert.equal(
        board.getCoverage(coverage.id).prompt_digest,
        launcherPromptDigest(`Read the prepared prompt in ${output}.`),
    );

    write('.env', 'OTHER="DO_NOT_ECHO_VALUE"\n');
    const next = {
        ...coverage,
        id: '978341cb-b864-4286-b4e0-9029b850366c',
        starts_on: '2027-01-02',
        ends_on: '2027-01-02',
    };
    const rejected = await reserve(next);
    assert.equal(rejected.status, 503);
    const body = await rejected.text();
    assert.match(body, /SOURCE/);
    assert.doesNotMatch(body, /DO_NOT_ECHO_VALUE/);
    assert.throws(() => board.getCoverage(next.id), { status: 404 });
    assert.throws(() => readFileSync(join(output, 'prompt-lead.md')), { code: 'ENOENT' });

    t.mock.method(console, 'warn', () => {});
    writeFileSync(
        join(directory, 'coverage-launcher.json'),
        JSON.stringify({ projectId, model: 'fixture/model', prompt: 'Existing launcher.' }),
    );
    assert.equal((await reserve(next)).status, 200);
    assert.throws(() => readFileSync(join(output, 'prompt-lead.md')), { code: 'ENOENT' });
});

test('only the active registered Lead can rebuild and recover the prompt directory', async (t) => {
    const { directory, output, write } = fixture(t);
    let now = new Date('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => now });
    const shift = board.reserveCoverage(coverage.id, coverage, {
        projectId,
        model: 'fixture/model',
        promptDigest: launcherPromptDigest('fixture'),
    }).shifts[0];
    board.claimCoverageLauncher(shift.id);
    board.confirmCoverageLauncher(shift.id, { taskId: 'fixture', nextRunAt: shift.starts_at });
    now = new Date(shift.starts_at + 60_000);
    const token = 'c'.repeat(64);
    const leadSessionId = 'ses_fixture-lead';
    const service = createBoardServer(board, 'dashboard', directory, token, {
        verifyLead: async ({ taskId, sessionId }) =>
            taskId === 'fixture' && sessionId === leadSessionId,
    });
    service.listen(0, '127.0.0.1');
    await once(service, 'listening');
    const file = reportingFile(directory);
    publishReportingAddress(file, (service.address() as AddressInfo).port, token);
    t.after(async () => {
        await close(service);
        board.close();
    });
    write('prompt-lead.md', 'Lead watches {{SOURCE}}.');
    write('.env', 'SOURCE="Lead feed"\n');
    const tools = reportTools(file);
    const call = (name: string, sessionID: string) => {
        const tool = tools.find((entry) => entry.name === name);
        assert.ok(tool);
        return tool.execute(
            { shift_id: shift.id },
            { sessionID, signal: AbortSignal.timeout(3000) },
        );
    };
    const refresh = (sessionId: string) => call('cpk_render_prompts', sessionId);
    await assert.rejects(refresh(leadSessionId), /registered Lead/);
    await call('cpk_register_lead', leadSessionId);
    await assert.rejects(refresh('ses_other'), /registered Lead/);
    const response = await refresh(leadSessionId);
    assert.deepEqual(JSON.parse(response.content), {
        prompts_dir: output,
        files: ['prompt-lead.md'],
    });
    assert.equal(readFileSync(join(output, 'prompt-lead.md'), 'utf8'), 'Lead watches Lead feed.\n');
    now = new Date(shift.ends_at);
    await assert.rejects(refresh(leadSessionId), /active shift/);
});
