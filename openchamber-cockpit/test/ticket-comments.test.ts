import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('agent comments post directly, start with updated_at === created_at, and bump updated_at on own edits', async (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const ticket = board.createTicket({ title: 'Handoff' });
    const posted = board.postAgentComment(ticket.key, 'ses_fixture', { body_md: 'Initial note' });
    assert.equal(posted.body_md, 'Initial note');
    assert.equal(posted.author, 'ses_fixture');
    assert.equal(posted.updated_at, posted.created_at);
    assert.equal(board.snapshot().tickets[0].comment_count, 1);

    assert.throws(
        () =>
            board.postAgentComment(ticket.key, 'ses_other', {
                comment_id: posted.id,
                body_md: 'Hijack',
            }),
        { status: 403 },
    );

    await new Promise((resolve) => setTimeout(resolve, 2));
    const edited = board.postAgentComment(ticket.key, 'ses_fixture', {
        comment_id: posted.id,
        body_md: 'Revised note',
    });
    assert.equal(edited.body_md, 'Revised note');
    assert.ok(edited.updated_at > edited.created_at);
    assert.equal(board.getTicket(ticket.key).row_version, ticket.row_version);
});

test('a human edit replaces the published text only if the displayed body still matches', async (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key, row_version } = board.createTicket({ title: 'Handoff' });
    const posted = board.commentAction(key, { action: 'post', body_md: 'My note' });
    assert.equal(posted.comments[0].updated_at, posted.comments[0].created_at);

    await new Promise((resolve) => setTimeout(resolve, 2));
    const change = {
        action: 'edit',
        comment_id: posted.comments[0].id,
        expected_body_md: 'My note',
    };
    const revised = board.commentAction(key, { ...change, body_md: 'Updated note' });
    assert.equal(revised.comments[0].body_md, 'Updated note');
    assert.ok(revised.comments[0].updated_at > revised.comments[0].created_at);
    assert.equal(revised.detail_revision, posted.detail_revision + 1);
    assert.equal(board.getTicket(key).row_version, row_version);
    assert.throws(
        () => board.commentAction(key, { ...change, body_md: 'Stale edit' }),
        /comment changed/i,
    );
});
