import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { coverageLauncherName, coverageShifts, planCoverage } from '../service/coverage-plan.ts';
import { createBoardServer } from '../service/main.ts';
import type { openTaskBoard } from '../service/task-board.ts';

type Board = ReturnType<typeof openTaskBoard>;

const cleanups = new WeakMap<TestContext, Array<() => unknown>>();

export function defer(t: TestContext, fn: () => unknown) {
    let stack = cleanups.get(t);
    if (!stack) {
        const list: Array<() => unknown> = [];
        stack = list;
        cleanups.set(t, list);
        t.after(async () => {
            while (list.length > 0) await list.pop()?.();
        });
    }
    stack.push(fn);
}

export function closeServer(server: Server) {
    if (!server.listening) return Promise.resolve();
    return new Promise<void>((resolve) => server.close(() => resolve()));
}

export function closeBoard(board: Board | undefined) {
    try {
        board?.close();
    } catch {
        // Already closed before teardown.
    }
}

export function tempCockpit(t: TestContext, prefix = 'cockpit-test-') {
    const root = mkdtempSync(join(tmpdir(), prefix));
    const directory = join(root, 'guest-data', 'cockpit');
    mkdirSync(directory, { recursive: true });
    defer(t, () => rmSync(root, { recursive: true, force: true }));
    return { root, directory, dbPath: join(directory, 'cockpit.sqlite') };
}

export async function listenServer(t: TestContext, server: Server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    defer(t, () => closeServer(server));
    return { port, origin: `http://127.0.0.1:${port}`, server };
}

export function startBoardHttp(
    t: TestContext,
    board: Board,
    {
        token = 'dashboard-fixture',
        directory,
        reportingToken = 'reporting-fixture',
        verifyLead,
    }: {
        token?: string;
        directory?: string;
        reportingToken?: string;
        verifyLead?: Parameters<typeof createBoardServer>[4] extends infer O
            ? O extends { verifyLead?: infer V }
                ? V
                : never
            : never;
    } = {},
) {
    const server = createBoardServer(board, token, directory, reportingToken, { verifyLead });
    return listenServer(t, server);
}

export async function startFakeDesktop(t: TestContext, root: string, handler: RequestListener) {
    const started = await listenServer(t, createServer(handler));
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ desktopLocalPort: started.port }));
    return started;
}

export function seedConfirmedCoverage(
    board: Board,
    id: string,
    draft: Record<string, unknown> = {
        mode: 'business_hours',
        date_range: true,
        timezone: 'UTC',
        starts_on: '2027-01-01',
        starts_at_time: '09:00',
        ends_on: '2027-01-02',
        ends_at_time: '17:00',
    },
    target = {
        projectId: 'openchamber:chats',
        model: 'fixture/model',
        promptDigest: 'a'.repeat(64),
    },
) {
    const plan = planCoverage(draft, Date.parse('2026-01-01T00:00Z'));
    const shifts = [...coverageShifts(plan)].map((shift, index) => ({
        occurrence: index + 1,
        starts_at: shift.starts_at,
        ends_at: shift.ends_at,
        launcher_name: coverageLauncherName(id, index + 1),
        native_task_id: `launcher-${index + 1}`,
    }));
    return board.saveCoverageWindow(id, plan, target, shifts);
}
