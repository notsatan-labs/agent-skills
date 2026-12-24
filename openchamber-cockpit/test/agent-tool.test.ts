import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import plugin from '../agent/index.ts';
import type { ReportingTool } from '../agent/tools.ts';
import { startBoardService } from '../service/main.ts';
import { reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('the native tool stays with its managed profile after Desktop adopts its worker', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'reporting-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const desktopRoot = join(root, 'desktop');
    const directory = join(desktopRoot, 'guest-data', 'cockpit');
    const otherRoot = join(root, 'other');
    const otherDirectory = join(otherRoot, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    mkdirSync(otherDirectory, { recursive: true });
    const fixture = openTaskBoard(join(directory, 'cockpit.sqlite'));
    const ticket = fixture.createTicket({ title: 'Ready for a link' });
    fixture.close();
    const other = openTaskBoard(join(otherDirectory, 'cockpit.sqlite'));
    other.createTicket({ title: 'Same key, different profile' });
    other.close();

    const endpoint = reportingFile(directory);
    async function registeredTool(file: string) {
        let tool: ReportingTool | undefined;
        const context: Parameters<typeof plugin.setup>[0] & {
            options: { reporting_file: string };
        } = {
            options: { reporting_file: file },
            tool: {
                async transform(edit) {
                    edit({
                        add: (definition) => {
                            if (definition.name === 'cpk_attach_chat') tool = definition;
                        },
                    });
                },
            },
        };
        await plugin.setup(context);
        assert.ok(tool);
        return tool;
    }
    const environment = {
        OPENCHAMBER_DATA_DIR: otherRoot,
        OPENCODE_CONFIG: join(desktopRoot, 'run', 'instances', '1234', 'opencode.managed.json'),
    };
    for (const [name, value] of Object.entries(environment)) {
        const previous = process.env[name];
        process.env[name] = value;
        t.after(() => {
            if (previous === undefined) delete process.env[name];
            else process.env[name] = previous;
        });
    }
    const tool = await registeredTool(endpoint);
    assert.deepEqual(Object.keys(tool.input.properties), ['cpk']);
    const otherServer = startBoardService(otherDirectory, 0, 'other-dashboard-fixture');
    // A recovered native worker and the replacement service may have different parents.
    const service = spawn(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `import { startBoardService } from ${JSON.stringify(new URL('../service/main.ts', import.meta.url).href)};
         const server = startBoardService(process.argv[1], 0, 'dashboard-fixture');
        server.once('listening', () => process.stdout.write('ready'));
        process.once('SIGTERM', () => server.close());`,
            directory,
        ],
        { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const exited = once(service, 'exit');
    try {
        const [, [ready]] = await Promise.all([
            once(otherServer, 'listening'),
            Promise.race([once(service.stdout, 'data'), exited]),
        ]);
        assert.equal(String(ready), 'ready');
        if (process.platform !== 'win32') assert.equal(statSync(endpoint).mode & 0o777, 0o600);
        const context = { sessionID: 'ses_invoking_chat', signal: new AbortController().signal };
        const result = await tool.execute(
            { cpk: ticket.key, session_ref: 'ses_other_chat' },
            context,
        );
        assert.match(result.content, /linked.*CPK:1/i);
        const board = openTaskBoard(join(directory, 'cockpit.sqlite'));
        try {
            const sessions = board.getTicket(ticket.key).sessions;
            assert.deepEqual(
                sessions.map(({ session_ref, availability }) => ({ session_ref, availability })),
                [{ session_ref: 'ses_invoking_chat', availability: 'available' }],
            );
        } finally {
            board.close();
        }
        const retargeted = await registeredTool(reportingFile(otherDirectory));
        assert.match(
            (await retargeted.execute({ cpk: ticket.key }, context)).content,
            /already linked/i,
        );
        const otherBoard = openTaskBoard(join(otherDirectory, 'cockpit.sqlite'));
        try {
            assert.deepEqual(otherBoard.getTicket(ticket.key).sessions, []);
        } finally {
            otherBoard.close();
        }
    } finally {
        service.kill();
        await Promise.all([
            exited,
            new Promise<void>((resolve, reject) =>
                otherServer.close((error) => (error ? reject(error) : resolve())),
            ),
        ]);
    }
    assert.throws(() => statSync(endpoint), { code: 'ENOENT' });
});
