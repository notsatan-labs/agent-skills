import assert from 'node:assert/strict';
import { once } from 'node:events';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import plugin from '../agent/index.ts';
import type { ReportingTool } from '../agent/tools.ts';
import { startBoardService } from '../service/main.ts';
import { reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { closeServer, defer, tempCockpit } from './helpers.ts';

test('the native tool uses its managed profile reporting file and cleans up on shutdown', async (t) => {
    const primary = tempCockpit(t, 'reporting-primary-');
    const other = tempCockpit(t, 'reporting-other-');
    const fixture = openTaskBoard(primary.dbPath);
    const ticket = fixture.createTicket({ title: 'Ready for a link' });
    fixture.close();
    openTaskBoard(other.dbPath).close();

    const env = {
        OPENCHAMBER_DATA_DIR: other.root,
        OPENCODE_CONFIG: join(primary.root, 'run', 'instances', '1234', 'opencode.managed.json'),
    };
    for (const [name, value] of Object.entries(env)) {
        const previous = process.env[name];
        process.env[name] = value;
        t.after(() => {
            if (previous === undefined) delete process.env[name];
            else process.env[name] = previous;
        });
    }

    let tool: ReportingTool | undefined;
    await plugin.setup({
        tool: {
            async transform(edit) {
                edit({
                    add: (definition) => {
                        if (definition.name === 'cpk_attach_chat') tool = definition;
                    },
                });
            },
        },
    });
    assert.ok(tool);

    const server = startBoardService(primary.directory, 0, 'dashboard-fixture');
    const otherServer = startBoardService(other.directory, 0, 'other-dashboard-fixture');
    defer(t, () => closeServer(server));
    defer(t, () => closeServer(otherServer));
    await Promise.all([once(server, 'listening'), once(otherServer, 'listening')]);

    const endpoint = reportingFile(primary.directory);
    if (process.platform !== 'win32') assert.equal(statSync(endpoint).mode & 0o777, 0o600);
    const context = { sessionID: 'ses_invoking_chat', signal: new AbortController().signal };
    const result = await tool.execute({ cpk: ticket.key, session_ref: 'ses_other' }, context);
    assert.match(result.content, /linked.*CPK:1/i);

    await closeServer(server);
    assert.throws(() => statSync(endpoint), { code: 'ENOENT' });

    const board = openTaskBoard(primary.dbPath);
    defer(t, () => board.close());
    assert.equal(board.getTicket(ticket.key).sessions[0].session_ref, 'ses_invoking_chat');
});
