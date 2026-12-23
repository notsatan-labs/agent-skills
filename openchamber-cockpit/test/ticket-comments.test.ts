import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';

test('approval publishes only the current draft to its original ticket', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const first = board.createTicket({ title: 'Handoff', lane_id: 'review' });
    const second = board.createTicket({ title: 'Other ticket', lane_id: 'backlog' });
    const prior = board.draftComment(first.key, 'ses_fixture', { body_md: 'Draft A' });
    const current = board.draftComment(first.key, 'ses_fixture', {
        comment_id: prior.id,
        body_md: 'Draft B',
    });
    assert.equal(current.body_md, null);
    assert.equal(
        board.snapshot().tickets.find(({ key }) => key === first.key)?.approval_needed,
        true,
    );

    for (const [key, token] of [
        [first.key, prior.pending_token],
        [second.key, current.pending_token],
    ] as const) {
        assert.throws(
            () =>
                board.commentAction(key, {
                    action: 'approve',
                    comment_id: prior.id,
                    pending_token: token,
                }),
            /draft has changed|comment not found/i,
        );
    }
    const published = board.commentAction(first.key, {
        action: 'approve',
        comment_id: prior.id,
        pending_token: current.pending_token,
    }).comments[0];
    assert.equal(published.body_md, 'Draft B');
    assert.equal(published.pending_body_md, null);
    assert.equal(published.author, 'ses_fixture');
    assert.equal(published.approved_by, 'human');
    assert.equal(published.updated_at, null);
    assert.equal(board.getTicket(first.key).row_version, first.row_version);
    assert.equal(
        board.snapshot().tickets.find(({ key }) => key === first.key)?.approval_needed,
        false,
    );
});

test('a human edit replaces the published text only if the displayed body still matches', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key, row_version } = board.createTicket({ title: 'Handoff', lane_id: 'review' });
    const posted = board.commentAction(key, { action: 'post', body_md: 'My note' });
    assert.equal(posted.comments[0].updated_at, null);

    const change = {
        action: 'edit',
        comment_id: posted.comments[0].id,
        expected_body_md: 'My note',
    };
    const revised = board.commentAction(key, { ...change, body_md: 'Updated note' });
    assert.equal(revised.comments[0].body_md, 'Updated note');
    assert.equal(typeof revised.comments[0].updated_at, 'number');
    assert.equal(revised.detail_revision, posted.detail_revision + 1);
    assert.equal(board.getTicket(key).row_version, row_version);
    assert.throws(
        () => board.commentAction(key, { ...change, body_md: 'Stale edit' }),
        /comment changed/i,
    );
});

test('rewriting a pending edit creates a human-authored comment and preserves published text', (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { key } = board.createTicket({ title: 'Handoff', lane_id: 'review' });
    const initial = board.draftComment(key, 'ses_fixture', { body_md: 'Original agent note' });
    board.commentAction(key, {
        action: 'approve',
        comment_id: initial.id,
        pending_token: initial.pending_token,
    });
    const edit = board.draftComment(key, 'ses_fixture', {
        comment_id: initial.id,
        body_md: 'Agent edit',
    });
    const rewritten = board.commentAction(key, {
        action: 'rewrite',
        comment_id: initial.id,
        pending_token: edit.pending_token,
        body_md: 'My edit',
    });
    assert.deepEqual(
        rewritten.comments.map(({ author, body_md, pending_token }) => ({
            author,
            body_md,
            pending_token,
        })),
        [
            { author: 'ses_fixture', body_md: 'Original agent note', pending_token: null },
            { author: 'human', body_md: 'My edit', pending_token: null },
        ],
    );
});
