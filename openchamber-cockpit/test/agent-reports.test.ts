import assert from 'node:assert/strict';
import test from 'node:test';
import { openTaskBoard } from '../service/task-board.ts';
import { seedConfirmedCoverage, startBoardHttp } from './helpers.ts';

test('reporting credentials scope chat links, reports, and dashboard-only draft approval', async (t) => {
    const board = openTaskBoard(':memory:');
    t.after(() => board.close());
    const { origin } = await startBoardHttp(t, board);
    const call = (
        method: string,
        path: string,
        token: string,
        body?: object,
        session = 'ses_reporter',
    ) =>
        fetch(origin + path, {
            method,
            headers: {
                authorization: `Bearer ${token}`,
                'content-type': 'application/json',
                'x-reporting-session': session,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });

    const personal = board.createTicket({ title: 'Personal follow-up', body_md: 'Saved' });
    const privateDraft = board.draftComment(personal.key, 'ses_other', { body_md: 'Private' });
    board.commentAction(personal.key, { action: 'post', body_md: 'Published' });

    // Token isolation + chat attachment
    assert.equal(
        (await call('POST', '/agent/attach-chat', 'dashboard-fixture', { cpk: personal.key }))
            .status,
        403,
    );
    assert.equal(
        (await call('POST', '/tickets', 'reporting-fixture', { title: 'Blocked' })).status,
        403,
    );
    const linked = await call('POST', '/agent/attach-chat', 'reporting-fixture', {
        cpk: personal.key,
        session_ref: 'ses_spoofed',
    });
    assert.deepEqual(await linked.json(), { key: personal.key, attached: true });
    assert.equal(board.getTicket(personal.key).sessions[0].session_ref, 'ses_reporter');
    assert.deepEqual(
        await (
            await call('POST', '/agent/attach-chat', 'reporting-fixture', { cpk: personal.key })
        ).json(),
        { key: personal.key, attached: false },
    );

    // Private drafts excluded from agent reads; agent cannot edit personal tasks
    const details = JSON.stringify(
        await (await call('GET', `/agent/tickets/${personal.key}`, 'reporting-fixture')).json(),
    );
    assert.match(details, /Published/);
    assert.doesNotMatch(details, /Private|pending_token/);
    assert.ok(privateDraft.pending_token && !details.includes(privateDraft.pending_token));

    const created = await call('POST', '/agent/reports', 'reporting-fixture', {
        title: 'Timed check recovered',
        body_md: 'Completed.',
        report_status: 'fyi',
        bucket: 'attention',
        creator: 'ses_spoofed',
    });
    assert.equal(created.status, 201);
    const report = await created.json();
    assert.equal(report.bucket, 'backlog');
    assert.equal(report.creator, 'ses_reporter');

    const update = {
        expected_detail_revision: report.detail_revision,
        changes: { bucket: 'attention' },
    };
    assert.equal(
        (await call('PATCH', `/agent/reports/${personal.key}`, 'reporting-fixture', update)).status,
        404,
    );
    assert.equal(
        (await call('PATCH', `/agent/reports/${report.key}`, 'reporting-fixture', update)).status,
        200,
    );
    assert.equal(
        (await call('PATCH', `/agent/reports/${report.key}`, 'reporting-fixture', update)).status,
        409,
    );

    // Agent drafts comment; only dashboard can approve current token
    const agentPath = `/agent/reports/${report.key}/comments`;
    const reviewPath = `/on-call/reports/${report.key}/comments`;
    const drafted = await (
        await call('POST', agentPath, 'reporting-fixture', { body_md: 'First finding.' })
    ).json();
    assert.deepEqual(drafted, { comment_id: 3, pending: true });
    assert.equal(
        (
            await call(
                'POST',
                agentPath,
                'reporting-fixture',
                { comment_id: drafted.comment_id, body_md: 'Hijack' },
                'ses_other',
            )
        ).status,
        403,
    );
    const token = board.getReport(report.key).comments[0].pending_token;
    const approve = { action: 'approve', comment_id: drafted.comment_id, pending_token: token };
    assert.equal((await call('POST', reviewPath, 'reporting-fixture', approve)).status, 403);
    const approved = await call('POST', reviewPath, 'dashboard-fixture', approve);
    assert.equal(approved.status, 200);
    assert.equal((await approved.json()).comments[0].approved_by, 'human');
});

test('POST /agent/tickets requires origin and refuses known On-Call sessions from creating Task Board tickets', async (t) => {
    const clock = Date.parse('2027-01-01T10:00Z');
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    t.after(() => board.close());
    const [shift] = seedConfirmedCoverage(board, '9a6e0913-4c00-4c0d-8824-86ba37b4358d').shifts;
    board.registerCoverageLead(shift.id, 'launcher-1', 'ses_oncall_lead');
    board.resetFleetCards('ses_oncall_lead', shift.id);
    board.registerFleetWorker('ses_oncall_lead', 'ses_oncall_worker', 'Watch', shift.id);

    const { origin } = await startBoardHttp(t, board);
    const create = (session: string, body: object) =>
        fetch(`${origin}/agent/tickets`, {
            method: 'POST',
            headers: {
                authorization: 'Bearer reporting-fixture',
                'content-type': 'application/json',
                'x-reporting-session': session,
            },
            body: JSON.stringify(body),
        });

    // Missing origin -> 400
    assert.equal((await create('ses_normal', { title: 'No origin', body_md: '' })).status, 400);

    // Regular agent can create a Task Board ticket with origin 'agent'
    const normalRes = await create('ses_normal', {
        origin: 'agent',
        title: 'Refactor parser',
        body_md: 'From a normal chat.',
    });
    assert.equal(normalRes.status, 201);
    const normal = await normalRes.json();
    assert.equal(normal.origin, 'agent');
    assert.equal(board.snapshot().tickets[0].origin, 'agent');

    // Regular agent can draft a comment for human approval on its Task Board ticket
    const draftRes = await fetch(`${origin}/agent/reports/${normal.key}/comments`, {
        method: 'POST',
        headers: {
            authorization: 'Bearer reporting-fixture',
            'content-type': 'application/json',
            'x-reporting-session': 'ses_normal',
        },
        body: JSON.stringify({ body_md: 'Draft update on parser.' }),
    });
    assert.equal(draftRes.status, 200);

    // Known On-Call Lead and Worker are refused from creating origin 'agent' tickets
    for (const session of ['ses_oncall_lead', 'ses_oncall_worker']) {
        assert.equal(
            (await create(session, { origin: 'agent', title: 'Sneaky task', body_md: '' })).status,
            403,
        );
        const onCallRes = await create(session, {
            origin: 'on_call',
            title: 'Real incident',
            body_md: 'Evidence.',
            report_status: 'action_required',
        });
        assert.equal(onCallRes.status, 201);
        assert.equal((await onCallRes.json()).origin, 'on_call');
    }
});
