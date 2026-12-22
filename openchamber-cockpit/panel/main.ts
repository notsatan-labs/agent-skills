import { connectHost, HostRequestError } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import type { CreatedTicket, TaskBoardSnapshot, TaskCard } from '../contracts.ts';

const host = connectHost();
const board = getElement('board', HTMLElement);
const summary = getElement('summary', HTMLElement);
const boardError = getElement('board-error', HTMLElement);
const refreshButton = getElement('refresh', HTMLButtonElement);
const newButton = getElement('new-ticket', HTMLButtonElement);
const discardButton = getElement('discard-draft', HTMLButtonElement);
const dialog = getElement('ticket-dialog', HTMLDialogElement);
const form = getElement('ticket-form', HTMLFormElement);
const title = getElement('ticket-title', HTMLInputElement);
const laneSelect = getElement('ticket-lane', HTMLSelectElement);
const ticketError = getElement('ticket-error', HTMLElement);
const saveButton = getElement('save-ticket', HTMLButtonElement);
const cancelButton = getElement('cancel-ticket', HTMLButtonElement);
const checkButton = getElement('check-board', HTMLButtonElement);

let connected = false;
let snapshot: TaskBoardSnapshot | undefined;
let refreshNumber = 0;
let resumeDraft = false;

function getElement<T extends HTMLElement>(id: string, elementType: new () => T): T {
    const element = document.getElementById(id);
    if (!(element instanceof elementType))
        throw new Error(`Missing or invalid Cockpit element: ${id}`);
    return element;
}

class UnconfirmedCreateError extends Error {
    constructor() {
        super('Could not confirm the save. Check the board before trying again.');
    }
}

function showError(element: HTMLElement, message = '') {
    element.textContent = message;
    element.hidden = !message;
}

async function request<T>(method: 'GET' | 'POST', path: string, data?: object): Promise<T> {
    let result: { status: number; body: string };
    try {
        result = await host.serviceRequest({
            method,
            path,
            ...(data === undefined ? {} : { body: JSON.stringify(data) }),
        });
    } catch (error) {
        if (error instanceof HostRequestError && error.code === 'NO_SERVICE') {
            throw new Error('Allow the Cockpit service in Settings → Extensions, then refresh.');
        }
        if (method === 'POST') throw new UnconfirmedCreateError();
        throw new Error('Could not reach Cockpit. Try Refresh.');
    }
    if (method === 'POST' && result.status >= 500) throw new UnconfirmedCreateError();
    let body: unknown;
    try {
        body = JSON.parse(result.body);
    } catch {
        if (method === 'POST' && result.status < 400) throw new UnconfirmedCreateError();
        throw new Error('Cockpit returned an unreadable response.');
    }
    if (result.status >= 400) {
        const message =
            body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
                ? body.error
                : 'Cockpit could not complete the request.';
        throw new Error(message);
    }
    return body as T;
}

function renderBoard(next: TaskBoardSnapshot) {
    const ticketsByLane = new Map<string, TaskCard[]>(next.lanes.map((lane) => [lane.id, []]));
    for (const ticket of next.tickets) {
        ticketsByLane.get(ticket.lane_id)?.push(ticket);
    }

    const lanes = next.lanes.map((lane) => {
        const tickets = ticketsByLane.get(lane.id) ?? [];
        const column = document.createElement('section');
        column.className = 'lane';
        column.dataset.lane = lane.id;

        const heading = document.createElement('h2');
        heading.textContent = lane.name;
        const count = document.createElement('span');
        count.className = 'lane-count';
        count.textContent = String(tickets.length);
        heading.append(count);
        column.append(heading);

        if (tickets.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'lane-empty';
            empty.textContent = 'No tickets';
            column.append(empty);
        }
        for (const ticket of tickets) {
            const card = document.createElement('article');
            card.className = 'ticket';
            const key = document.createElement('span');
            key.className = 'ticket-key';
            key.textContent = ticket.key;
            const label = document.createElement('h3');
            label.textContent = ticket.title;
            card.append(key, label);
            column.append(card);
        }

        return column;
    });
    board.replaceChildren(...lanes);
    const total = next.tickets.length;
    summary.textContent = `${total} ${total === 1 ? 'ticket' : 'tickets'}`;
}

async function refreshBoard() {
    const refresh = ++refreshNumber;
    refreshButton.disabled = true;
    showError(boardError);
    try {
        const result = await request<TaskBoardSnapshot>('GET', '/task-board');
        if (refresh === refreshNumber) {
            if (result.revision !== snapshot?.revision) {
                snapshot = result;
                renderBoard(result);
            }
            newButton.disabled = false;
        }
    } catch (error) {
        if (refresh === refreshNumber) {
            if (!snapshot) summary.textContent = 'Task board unavailable';
            showError(
                boardError,
                error instanceof Error ? error.message : 'Could not read the board.',
            );
        }
    } finally {
        if (refresh === refreshNumber) refreshButton.disabled = false;
    }
}

function clearDraftRecovery() {
    resumeDraft = false;
    newButton.textContent = '+ New ticket';
    discardButton.hidden = true;
}

host.onReady((context) => {
    applyHostReady(context, document.documentElement);
    if (!connected) {
        connected = true;
        void refreshBoard();
    }
});
document.addEventListener('visibilitychange', () => {
    if (connected && document.visibilityState === 'visible') void refreshBoard();
});
refreshButton.addEventListener('click', () => void refreshBoard());
newButton.addEventListener('click', () => {
    if (!snapshot) return;
    if (!resumeDraft) {
        form.reset();
        laneSelect.replaceChildren(...snapshot.lanes.map(({ name, id }) => new Option(name, id)));
    }
    clearDraftRecovery();
    showError(ticketError);
    checkButton.hidden = true;
    saveButton.disabled = false;
    dialog.showModal();
    title.focus();
});
cancelButton.addEventListener('click', () => dialog.close());
checkButton.addEventListener('click', () => {
    resumeDraft = true;
    newButton.textContent = 'Resume draft';
    newButton.disabled = true;
    discardButton.hidden = false;
    dialog.close();
    void refreshBoard();
});
discardButton.addEventListener('click', () => {
    form.reset();
    clearDraftRecovery();
    newButton.disabled = !snapshot;
    newButton.focus();
});
dialog.addEventListener('cancel', (event) => {
    if (cancelButton.disabled) event.preventDefault();
});

async function createTicket() {
    if (saveButton.disabled || !form.reportValidity()) return;
    const ticket = Object.fromEntries(new FormData(form));
    showError(ticketError);
    saveButton.disabled = true;
    cancelButton.disabled = true;
    try {
        await request<CreatedTicket>('POST', '/tickets', ticket);
        dialog.close();
        void refreshBoard();
    } catch (error) {
        checkButton.hidden = !(error instanceof UnconfirmedCreateError);
        showError(
            ticketError,
            error instanceof Error ? error.message : 'Could not save the ticket.',
        );
    } finally {
        saveButton.disabled = !checkButton.hidden;
        cancelButton.disabled = false;
    }
}

// The OpenChamber iframe allows scripts but blocks native form submissions.
saveButton.addEventListener('click', () => void createTicket());
title.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void createTicket();
    }
});
