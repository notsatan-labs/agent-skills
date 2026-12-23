import {
    type GuestProject,
    type GuestSessionRecord,
    type GuestSessionsSnapshot,
    type HostClient,
    HostRequestError,
} from '@openchamber/sdk';
import type { TicketSession, TicketSource } from '../contracts.ts';
import { normalizeSourceUrl, sourceKindForChat } from '../source-url.ts';
import { errorMessage, getElement, showError } from './dom.ts';

function capturedSources(chat: GuestSessionRecord, chats: GuestSessionRecord[]): TicketSource[] {
    const sources: TicketSource[] = [];
    for (const record of chats) {
        if (record.id !== chat.id && record.parentId !== chat.id) continue;
        for (const link of record.links ?? []) {
            const kind = sourceKindForChat(link.url, link.kind);
            if (!kind) continue;
            const url = normalizeSourceUrl(link.url, kind);
            if (url) {
                const title = link.title.replaceAll('\0', '').trim().slice(0, 200) || null;
                sources.push({ kind, url, title, context: null });
            }
        }
    }
    return sources;
}

function completeSessions(snapshot: GuestSessionsSnapshot): boolean {
    return snapshot.state === 'ready' && snapshot.coverage.every(({ state }) => state === 'ready');
}

function chatError(error: unknown, fallback: string): string {
    return error instanceof HostRequestError && error.code === 'NOT_GRANTED'
        ? 'Allow Sessions in Settings → Extensions to link or open chats.'
        : errorMessage(error, fallback);
}

export function connectChatEditor(
    host: Pick<HostClient, 'listProjects' | 'listSessions' | 'openSession'>,
    canOpen: () => boolean,
    capture: (sources: TicketSource[]) => number,
) {
    const list = getElement('ticket-sessions', HTMLUListElement);
    const picker = getElement('chat-picker', HTMLDetailsElement);
    const project = getElement('chat-project', HTMLSelectElement);
    const choice = getElement('chat-choice', HTMLSelectElement);
    const add = getElement('link-chat', HTMLButtonElement);
    const refresh = getElement('refresh-chats', HTMLButtonElement);
    const status = getElement('chat-status', HTMLElement);
    let attached: TicketSession[] = [];
    let choices: GuestSessionRecord[] = [];
    let titles = new Map<string, string>();
    let unavailable = new Set<string>();
    let directory: string | null = null;
    let editor = 0;
    let lookup = 0;

    function setChoices() {
        const alreadyLinked = new Set(attached.map(({ session_ref }) => session_ref));
        choice.replaceChildren(
            new Option('Choose a chat', ''),
            ...choices
                .filter(({ id }) => !alreadyLinked.has(id))
                .map(({ id, title }) => new Option(title || 'Untitled chat', id)),
        );
        add.disabled = true;
    }

    function render() {
        list.hidden = attached.length === 0;
        list.replaceChildren(
            ...attached.map(({ session_ref: ref, availability }) => {
                const row = document.createElement('li');
                const open = document.createElement('button');
                open.type = 'button';
                open.className = 'text-control related-ticket';
                open.textContent =
                    titles.get(ref) ??
                    (availability === 'deleted' ? 'Deleted chat' : 'Unavailable chat');
                open.title = ref;
                open.disabled = availability === 'deleted' && !titles.has(ref);
                open.addEventListener('click', () => {
                    if (!canOpen()) return;
                    const current = editor;
                    void host.openSession(ref).catch((error) => {
                        if (current !== editor) return;
                        if (error instanceof HostRequestError && error.code === 'NOT_FOUND') {
                            titles.delete(ref);
                            unavailable.add(ref);
                            render();
                        }
                        showError(status, chatError(error, 'Could not open the linked chat.'));
                    });
                });
                const unlink = document.createElement('button');
                unlink.type = 'button';
                unlink.textContent = 'Unlink';
                unlink.setAttribute('aria-label', `Unlink ${open.textContent}`);
                unlink.addEventListener('click', () => {
                    attached = attached.filter(({ session_ref }) => session_ref !== ref);
                    setChoices();
                    render();
                    picker.querySelector('summary')?.focus();
                });
                row.append(open, unlink);
                return row;
            }),
        );
    }

    function preferCurrent(projects: GuestProject[]) {
        const path = directory?.replaceAll('\\', '/');
        const current = projects
            .filter(({ directory }) => {
                const root = directory.replaceAll('\\', '/').replace(/\/$/, '');
                return path === root || path?.startsWith(`${root}/`);
            })
            .sort((a, b) => b.directory.length - a.directory.length)[0];
        return current ? [current, ...projects.filter(({ id }) => id !== current.id)] : projects;
    }

    async function refreshTitles(current: number) {
        const unresolved = new Set(attached.map(({ session_ref }) => session_ref));
        try {
            const { projects, state } = await host.listProjects();
            if (current !== editor) return;
            let complete = state === 'ready';
            for (const { id } of preferCurrent(projects)) {
                if (current !== editor || unresolved.size === 0) return;
                const snapshot = await host.listSessions(id);
                if (current !== editor) return;
                complete = complete && completeSessions(snapshot);
                for (const { id, title } of snapshot.sessions) {
                    if (unresolved.delete(id)) titles.set(id, title || 'Untitled chat');
                }
                render();
            }
            if (complete) for (const ref of unresolved) unavailable.add(ref);
        } catch {
            // A missing grant or incomplete host data cannot confirm deletion.
        }
    }

    async function readChoices(loadProjects = false) {
        const current = ++lookup;
        choices = [];
        setChoices();
        refresh.hidden = true;
        showError(status);
        try {
            if (loadProjects) {
                const snapshot = await host.listProjects();
                if (current !== lookup) return;
                project.replaceChildren(
                    ...preferCurrent(snapshot.projects).map(({ name, id }) => new Option(name, id)),
                );
                if (!project.value && snapshot.state !== 'ready') {
                    refresh.hidden = false;
                    showError(status, 'Projects are still loading.');
                    return;
                }
            }
            if (!project.value) {
                showError(status, 'No projects with chats are available.');
                return;
            }
            const snapshot = await host.listSessions(project.value);
            if (current !== lookup) return;
            if (!completeSessions(snapshot)) {
                refresh.hidden = false;
                showError(status, 'Chats are still loading.');
                return;
            }
            choices = snapshot.sessions;
            for (const { id, title } of choices) titles.set(id, title || 'Untitled chat');
            setChoices();
            render();
        } catch (error) {
            if (current === lookup) {
                refresh.hidden = false;
                showError(status, chatError(error, 'Could not read chats.'));
            }
        }
    }

    picker.addEventListener('toggle', () => {
        if (picker.open) void readChoices(true);
    });
    project.addEventListener('change', () => void readChoices());
    refresh.addEventListener('click', () => void readChoices(!project.value));
    choice.addEventListener('change', () => {
        add.disabled = !choice.value;
    });
    add.addEventListener('click', () => {
        const chat = choices.find(({ id }) => id === choice.value);
        if (!chat || attached.some(({ session_ref }) => session_ref === chat.id)) return;
        attached.push({ session_ref: chat.id, availability: 'available' });
        const skipped = capture(capturedSources(chat, choices));
        showError(status, skipped ? 'Some chat links could not fit in Linked work.' : undefined);
        setChoices();
        render();
        choice.focus();
    });

    return {
        setDirectory(value: string | null) {
            directory = value;
        },
        set(sessions: TicketSession[]) {
            const current = ++editor;
            ++lookup;
            attached = [...sessions];
            titles = new Map();
            unavailable = new Set();
            choices = [];
            picker.open = false;
            project.replaceChildren();
            refresh.hidden = true;
            setChoices();
            showError(status);
            render();
            if (attached.length) void refreshTitles(current);
        },
        values: (): TicketSession[] =>
            attached.map(({ session_ref, availability }) => ({
                session_ref,
                availability: titles.has(session_ref)
                    ? 'available'
                    : unavailable.has(session_ref) && availability !== 'deleted'
                      ? 'unavailable'
                      : availability,
            })),
    };
}
