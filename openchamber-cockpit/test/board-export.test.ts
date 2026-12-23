import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createBoardServer } from '../service/main.ts';
import { openTaskBoard } from '../service/task-board.ts';

test('exports saved tickets to private files without private approval drafts', async (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'board-export-'));
    const board = openTaskBoard(':memory:');
    const server = createBoardServer(board, 'test-token', directory);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
        board.close();
        rmSync(directory, { recursive: true, force: true });
    });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const { key, row_version } = board.createTicket({
        title: 'Keep this archived item',
        lane_id: 'review',
        body_md: 'Saved notes',
        sources: [{ kind: 'pr', url: 'https://github.com/sample/tools/pull/42' }],
    });
    board.updateTicket(key, { expected_row_version: row_version, archived: true });
    board.commentAction(key, { action: 'post', body_md: 'Published comment' });
    const draft = board.draftComment(key, 'ses_fixture', { body_md: 'Unapproved text' });
    const exportData = (format: string, key?: string) =>
        fetch(`http://127.0.0.1:${address.port}/exports`, {
            method: 'POST',
            headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
            body: JSON.stringify({ format, key }),
        });

    assert.equal((await exportData('csv')).status, 400);
    assert.equal((await exportData('json', 'CPK:999')).status, 404);
    assert.deepEqual(readdirSync(directory), []);

    const response = await exportData('json');
    assert.equal(response.status, 201);
    const { path } = await response.json();
    assert.equal(dirname(path), join(directory, 'exports'));
    assert.equal(statSync(path).mode & 0o077, 0);
    const content = readFileSync(path, 'utf8');
    assert.match(content, /Saved notes/);
    assert.match(content, /Published comment/);
    assert.match(content, /"archived": true/);
    assert.match(content, /https:\/\/github.com\/sample\/tools\/pull\/42/);
    assert.ok(!content.includes('Unapproved text'));
    assert.ok(draft.pending_token && !content.includes(draft.pending_token));

    const single = await exportData('markdown', 'CPK-1');
    assert.equal(single.status, 201);
    assert.match(
        readFileSync((await single.json()).path, 'utf8'),
        /CPK:1.*Keep this archived item/,
    );
    assert.equal(readdirSync(join(directory, 'exports')).length, 2);
});
