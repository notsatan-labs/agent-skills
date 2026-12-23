import type { HostClient } from '@openchamber/sdk';
import type { TicketSession } from '../contracts.ts';
import { errorMessage, getElement, showError } from './dom.ts';

const linkDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function connectChatViewer(
    host: Pick<HostClient, 'listProjects' | 'listSessions' | 'openSession'>,
    canOpen: () => boolean,
) {
    const section = getElement('linked-chats', HTMLElement);
    const heading = getElement('linked-chats-heading', HTMLElement);
    const list = getElement('ticket-sessions', HTMLUListElement);
    const error = getElement('chat-status', HTMLElement);
    let generation = 0;

    return (sessions: TicketSession[]) => {
        const current = ++generation;
        const buttons = new Map<string, HTMLButtonElement>();
        section.hidden = sessions.length === 0;
        heading.textContent = sessions.length === 1 ? 'Linked chat' : 'Linked chats';
        showError(error);
        list.replaceChildren(
            ...sessions.map(({ session_ref: ref, availability, linked_at }) => {
                const row = document.createElement('li');
                const open = document.createElement('button');
                open.type = 'button';
                open.className = 'text-control related-ticket';
                open.title = ref;
                open.textContent = availability === 'deleted' ? 'Deleted chat' : 'Linked chat';
                open.disabled = availability === 'deleted';
                open.addEventListener('click', () => {
                    if (!canOpen()) return;
                    void host.openSession(ref).catch((failure) => {
                        if (generation === current)
                            showError(
                                error,
                                errorMessage(failure, 'Could not open the linked chat.'),
                            );
                    });
                });
                if (availability !== 'deleted') buttons.set(ref, open);
                row.append(open);
                const date = new Date(linked_at);
                if (Number.isFinite(date.valueOf())) {
                    const linked = document.createElement('time');
                    linked.className = 'source-meta';
                    linked.dateTime = date.toISOString();
                    linked.title = date.toLocaleString();
                    linked.textContent = `Linked ${linkDate.format(date)}`;
                    row.append(linked);
                }
                return row;
            }),
        );
        if (buttons.size === 0) return;
        void resolveTitles();

        async function resolveTitles() {
            try {
                const { projects } = await host.listProjects();
                for (const { id } of projects) {
                    if (generation !== current || buttons.size === 0) return;
                    const snapshot = await host.listSessions(id);
                    if (generation !== current) return;
                    for (const { id, title } of snapshot.sessions) {
                        const button = buttons.get(id);
                        if (button) {
                            button.textContent = title || 'Untitled chat';
                            button.disabled = false;
                            buttons.delete(id);
                        }
                    }
                }
            } catch {
                // Missing host data cannot establish that a chat was deleted.
            }
            if (generation === current) {
                for (const button of buttons.values()) button.textContent = 'Unavailable';
            }
        }
    };
}
