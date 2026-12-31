import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { reportTools } from '../agent/tools.ts';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { renderPrompts } from '../service/prompt-rendering.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';
import {
    closeServer,
    defer,
    seedConfirmedCoverage,
    startBoardHttp,
    tempCockpit,
} from './helpers.ts';

test('renderPrompts substitutes dotenv placeholders without mutating env and wipes stale output on missing keys', (t) => {
    const { directory } = tempCockpit(t, 'cockpit-prompts-');
    const source = join(directory, 'prompts');
    const output = join(directory, 'rendered-prompts');
    mkdirSync(source);
    const write = (name: string, text: string) =>
        writeFileSync(join(source, name), text, { mode: 0o600 });

    const originalEnv = process.env.ALERT_SOURCE;
    write('prompt-worker.md', 'Check the assigned source.\n');
    write('prompt-worker-alerts.md', 'Read {{ALERT_SOURCE}}.\n');
    write('.env', 'ALERT_SOURCE="$& $HOME {{OTHER}}"\n');

    const prepared = renderPrompts(directory, source);
    assert.deepEqual(prepared, { prompts_dir: output, files: ['prompt-worker-alerts.md'] });
    assert.equal(
        readFileSync(join(output, 'prompt-worker-alerts.md'), 'utf8'),
        'Check the assigned source.\n\nRead $& $HOME {{OTHER}}.\n',
    );
    assert.equal(process.env.ALERT_SOURCE, originalEnv);
    assert.throws(() => readFileSync(join(output, 'prompt-worker.md')), { code: 'ENOENT' });

    write('.env', 'UNRELATED="DO_NOT_ECHO_VALUE"\n');
    assert.throws(
        () => renderPrompts(directory, source),
        (error: Error) =>
            /ALERT_SOURCE/.test(error.message) && !/DO_NOT_ECHO_VALUE/.test(error.message),
    );
    assert.throws(() => readFileSync(join(output, 'prompt-worker-alerts.md')), { code: 'ENOENT' });
});

test('the built service bundle defaults to the repo prompts directory and restricts cpk_render_prompts to the Lead', async (t) => {
    const { root, directory } = tempCockpit(t, 'cockpit-prompts-lead-');
    const repoPrompts = join(root, 'prompts');
    const serviceDir = join(root, 'openchamber-cockpit', 'service');
    mkdirSync(repoPrompts, { recursive: true });
    mkdirSync(serviceDir, { recursive: true });
    writeFileSync(join(repoPrompts, 'prompt-lead.md'), 'Lead watches {{SOURCE}}.');
    writeFileSync(join(repoPrompts, '.env'), 'SOURCE="Lead feed"\n');

    // Smoke-check the built service/main.js bundle startup reading <repo>/prompts -> <dataDir>/rendered-prompts
    const bundle = join(serviceDir, 'main.mjs');
    copyFileSync(new URL('../service/main.js', import.meta.url), bundle);
    copyFileSync(new URL('../service/schema.sql', import.meta.url), join(serviceDir, 'schema.sql'));
    const { startBoardService }: Pick<typeof import('../service/main.ts'), 'startBoardService'> =
        await import(pathToFileURL(bundle).href);
    const booted = startBoardService(directory, 0, 'dashboard');
    defer(t, () => closeServer(booted));
    await once(booted, 'listening');
    await closeServer(booted);
    assert.equal(
        readFileSync(join(directory, 'rendered-prompts', 'prompt-lead.md'), 'utf8'),
        'Lead watches Lead feed.\n',
    );

    // Lead-only cpk_render_prompts authorization (pointing coverage-launcher.json promptsDir at repoPrompts)
    writeFileSync(
        join(directory, 'coverage-launcher.json'),
        JSON.stringify({ promptsDir: repoPrompts }),
    );
    let now = new Date('2027-01-01T08:00Z');
    const board = openTaskBoard(':memory:', { now: () => now });
    t.after(() => board.close());
    const [shift] = seedConfirmedCoverage(
        board,
        '6bc6c3a1-4543-4c51-8d45-c1da74213f34',
        {
            mode: 'continuous',
            date_range: true,
            timezone: 'UTC',
            starts_on: '2027-01-01',
            starts_at_time: '09:00',
            ends_on: '2027-01-01',
            ends_at_time: '17:00',
        },
        {
            projectId: 'openchamber:chats',
            model: 'fixture/model',
            promptDigest: launcherPromptDigest('fixture'),
        },
    ).shifts;
    now = new Date(shift.starts_at + 60_000);
    const token = 'c'.repeat(64);
    const { port } = await startBoardHttp(t, board, {
        directory,
        reportingToken: token,
    });
    const file = reportingFile(directory);
    publishReportingAddress(file, port, token);
    const tools = reportTools(file);
    const call = (name: string, sessionID: string) => {
        const tool = tools.find((entry) => entry.name === name);
        assert.ok(tool);
        return tool.execute(
            { shift_id: shift.id },
            { sessionID, signal: AbortSignal.timeout(3000) },
        );
    };

    await assert.rejects(call('cpk_render_prompts', 'ses_fixture-lead'), /registered Lead/);
    await call('cpk_register_lead', 'ses_fixture-lead');
    await assert.rejects(call('cpk_render_prompts', 'ses_other'), /registered Lead/);
    const rendered = JSON.parse((await call('cpk_render_prompts', 'ses_fixture-lead')).content);
    assert.deepEqual(rendered.files, ['prompt-lead.md']);
    now = new Date(shift.ends_at);
    await assert.rejects(call('cpk_render_prompts', 'ses_fixture-lead'), /SHIFT_ENDED/);
});
