import assert from 'node:assert/strict';
import test from 'node:test';
import { reportTools } from '../agent/tools.ts';
import { launcherPromptDigest } from '../service/desktop-control.ts';
import { publishReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { openTaskBoard } from '../service/task-board.ts';
import { seedConfirmedCoverage, startBoardHttp, tempCockpit } from './helpers.ts';

test('a scheduled Lead registers only its verified chat and retries safely', async (t) => {
    const { directory } = tempCockpit(t, 'coverage-lead-');
    let clock = Date.parse('2027-01-01T08:00Z');
    t.mock.method(Date, 'now', () => clock);
    const board = openTaskBoard(':memory:', { now: () => new Date(clock) });
    t.after(() => board.close());
    const token = 'a'.repeat(64);
    const [shift] = seedConfirmedCoverage(
        board,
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
        {
            projectId: 'openchamber:chats',
            model: 'fixture/model',
            promptDigest: launcherPromptDigest('hi'),
        },
    ).shifts;

    let lookups = 0;
    const verified = await startBoardHttp(t, board, {
        directory,
        reportingToken: token,
        verifyLead: async (candidate) => {
            lookups++;
            return (
                candidate.taskId === 'launcher-1' && candidate.sessionId === 'ses_scheduled-lead'
            );
        },
    });
    const unwired = await startBoardHttp(t, board, { directory, reportingToken: token });
    const file = reportingFile(directory);
    publishReportingAddress(file, verified.port, token);

    const register = (session: string, origin = verified.origin, auth = `Bearer ${token}`) =>
        fetch(`${origin}/agent/coverage/register-lead`, {
            method: 'POST',
            headers: {
                authorization: auth,
                'content-type': 'application/json',
                'x-reporting-session': session,
            },
            body: JSON.stringify({ shift_id: shift.id }),
        });

    assert.equal(
        (await register('ses_scheduled-lead', verified.origin, 'Bearer dashboard-fixture')).status,
        403,
    );
    assert.equal((await register('ses_scheduled-lead')).status, 409);

    clock = shift.starts_at + 60_000;
    assert.equal((await register('ses_scheduled-lead', unwired.origin)).status, 503);
    assert.equal((await register('ses_other')).status, 409);

    const tool = reportTools(file).find(({ name }) => name === 'cpk_register_lead');
    assert.ok(tool);
    const result = await tool.execute(
        { shift_id: shift.id },
        { sessionID: 'ses_scheduled-lead', signal: new AbortController().signal },
    );
    assert.deepEqual(JSON.parse(result.content), {
        shift_id: shift.id,
        lead_session_id: 'ses_scheduled-lead',
        registered_at: clock,
    });
    const afterRegister = lookups;
    assert.equal((await register('ses_other')).status, 409);
    clock = shift.ends_at + 60_000;
    assert.equal((await register('ses_scheduled-lead')).status, 200);
    assert.equal(lookups, afterRegister);
});
