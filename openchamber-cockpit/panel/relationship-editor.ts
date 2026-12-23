import {
    MAX_TICKET_LINKS,
    RELATION_LABELS,
    type TicketLink,
    type TicketLinkInput,
} from '../contracts.ts';
import { parseTicketId } from '../ticket-key.ts';
import { getElement } from './dom.ts';

type DraftLink = TicketLinkInput & { title?: string };

export function connectRelationshipEditor(openTicket: (key: string) => void) {
    const list = getElement('ticket-links', HTMLUListElement);
    const fields = getElement('relationship-fields', HTMLDetailsElement);
    const summary = getElement('relationship-summary', HTMLElement);
    const input = getElement('link-key', HTMLInputElement);
    const kind = getElement('link-kind', HTMLSelectElement);
    const add = getElement('add-link', HTMLButtonElement);
    let links: DraftLink[] = [];
    let currentKey: string | undefined;

    for (const [value, label] of Object.entries(RELATION_LABELS)) {
        kind.add(new Option(label, value));
    }

    function render() {
        list.hidden = links.length === 0;
        list.replaceChildren(
            ...links.map((link) => {
                const row = document.createElement('li');
                const open = document.createElement('button');
                open.type = 'button';
                open.className = 'text-control related-ticket';
                const key = document.createElement('span');
                key.className = 'relationship-key';
                key.textContent = link.key;
                open.append(`${RELATION_LABELS[link.kind]} `, key);
                if (link.title) {
                    const title = document.createElement('span');
                    title.className = 'relationship-title';
                    title.textContent = link.title;
                    open.append(title);
                }
                open.addEventListener('click', () => openTicket(link.key));
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'remove-relationship';
                remove.textContent = '×';
                remove.setAttribute(
                    'aria-label',
                    `Remove ${RELATION_LABELS[link.kind]} ${link.key}`,
                );
                remove.title = remove.getAttribute('aria-label') ?? '';
                remove.addEventListener('click', () => {
                    links = links.filter((other) => other !== link);
                    input.setCustomValidity('');
                    render();
                    if (fields.open) input.focus();
                    else summary.focus();
                });
                row.append(open, remove);
                return row;
            }),
        );
    }

    function inputError(message: string) {
        fields.open = true;
        input.setCustomValidity(message);
        return input.reportValidity();
    }

    function applyPending() {
        if (!input.value.trim()) return true;
        const id = parseTicketId(input.value);
        if (id === null) return inputError('Enter a ticket key such as CPK:42.');
        const key = `CPK:${id}`;
        if (key === currentKey) return inputError('A ticket cannot be linked to itself.');
        const relationship = kind.value as TicketLink['kind'];
        if (links.some((link) => link.kind === relationship && link.key === key)) {
            return inputError('This relationship is already on the ticket.');
        }
        if (links.length >= MAX_TICKET_LINKS) {
            return inputError(`Use at most ${MAX_TICKET_LINKS} relationships per ticket.`);
        }
        links.push({ key, kind: relationship });
        input.value = '';
        input.setCustomValidity('');
        render();
        return true;
    }

    input.addEventListener('input', () => input.setCustomValidity(''));
    kind.addEventListener('change', () => input.setCustomValidity(''));
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            add.click();
        }
    });
    add.addEventListener('click', () => {
        if (applyPending()) input.focus();
    });

    return {
        set(values: DraftLink[], key?: string) {
            links = [...values];
            currentKey = key;
            input.value = '';
            kind.value = 'related';
            input.setCustomValidity('');
            render();
        },
        values: (): TicketLinkInput[] => links.map(({ kind, key }) => ({ kind, key })),
        hasPending: () => Boolean(input.value.trim()),
        applyPending,
    };
}
