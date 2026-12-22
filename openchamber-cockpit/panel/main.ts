import { connectHost, HostRequestError } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import type {
    CreatedTicket,
    TaskBoardSnapshot,
    TaskCard,
    TaskLane,
    TaskTicket,
} from '../contracts.ts';

const host = connectHost();
const board = getElement('board', HTMLElement);
const summary = getElement('summary', HTMLElement);
const boardError = getElement('board-error', HTMLElement);
const refreshButton = getElement('refresh', HTMLButtonElement);
const newButton = getElement('new-ticket', HTMLButtonElement);
const discardButton = getElement('discard-draft', HTMLButtonElement);
const findKey = getElement('find-key', HTMLInputElement);
const findButton = getElement('find-ticket', HTMLButtonElement);
const archive = getElement('cockpit-archive', HTMLDetailsElement);
const archiveSummary = getElement('archive-summary', HTMLElement);
const archiveTickets = getElement('archive-tickets', HTMLElement);
const dialog = getElement('ticket-dialog', HTMLDialogElement);
const form = getElement('ticket-form', HTMLFormElement);
const ticketHeading = getElement('ticket-heading', HTMLElement);
const title = getElement('ticket-title', HTMLInputElement);
const notes = getElement('ticket-notes', HTMLTextAreaElement);
const laneSelect = getElement('ticket-lane', HTMLSelectElement);
const ticketStatus = getElement('ticket-status', HTMLElement);
const resolved = getElement('ticket-resolved', HTMLSelectElement);
const archived = getElement('ticket-archived', HTMLInputElement);
const activity = getElement('ticket-activity', HTMLDetailsElement);
const events = getElement('ticket-events', HTMLOListElement);
const ticketError = getElement('ticket-error', HTMLElement);
const saveButton = getElement('save-ticket', HTMLButtonElement);
const cancelButton = getElement('cancel-ticket', HTMLButtonElement);
const checkButton = getElement('check-board', HTMLButtonElement);
const reloadButton = getElement('reload-ticket', HTMLButtonElement);

interface TicketDraft {
    title: string;
    body_md: string;
    lane_id: string;
}

type BoardFocus = { laneId: string } | { ticketKey: string };

let connected = false;
let snapshot: TaskBoardSnapshot | undefined;
let refreshNumber = 0;
let shownRevision: number | undefined;
let renamingLane = false;
let detailRequest = 0;
let editedTicket: TaskTicket | undefined;
let recoveredDraft: TicketDraft | undefined;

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

class TicketChangedError extends Error {}

function showError(element: HTMLElement, message = '') {
    element.textContent = message;
    element.hidden = !message;
}

function errorMessage(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback;
}

async function request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    data?: object,
): Promise<T> {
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
        if (result.status === 409) throw new TicketChangedError(message);
        throw new Error(message);
    }
    return body as T;
}

function renderCard(ticket: TaskCard): HTMLElement {
    const card = document.createElement('article');
    card.className = 'ticket';
    const button = document.createElement('button');
    button.className = 'ticket-button';
    button.dataset.ticketKey = ticket.key;
    button.type = 'button';
    const key = document.createElement('span');
    key.className = 'ticket-key';
    key.textContent = ticket.key;
    const label = document.createElement('span');
    label.className = 'ticket-title';
    label.textContent = ticket.title;
    button.append(key, label);
    button.addEventListener('click', () => void openTicket(ticket.key));
    card.append(button);
    return card;
}

function focusBoardControl(target: BoardFocus) {
    const selector =
        'laneId' in target
            ? `[data-lane="${CSS.escape(target.laneId)}"] .lane-name`
            : `[data-ticket-key="${CSS.escape(target.ticketKey)}"]`;
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (button?.closest('details:not([open])')) {
        archiveSummary.focus();
    } else {
        (button ?? findKey).focus();
    }
}

function renderBoard(next: TaskBoardSnapshot) {
    if (renamingLane) return;
    shownRevision = next.revision;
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
        const name = document.createElement('button');
        name.type = 'button';
        name.className = 'lane-name';
        name.textContent = lane.name;
        name.title = 'Rename lane';
        name.addEventListener('click', () => beginLaneRename(lane, name));
        const count = document.createElement('span');
        count.className = 'lane-count';
        count.textContent = String(tickets.length);
        heading.append(name, count);
        column.append(heading);

        if (tickets.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'lane-empty';
            empty.textContent = 'No tickets';
            column.append(empty);
        }
        column.append(...tickets.map(renderCard));

        return column;
    });
    board.replaceChildren(...lanes);
    const total = next.tickets.length;
    summary.textContent = `${total} ${total === 1 ? 'ticket' : 'tickets'}`;
    const archivedCount = next.archived.length;
    archive.hidden = archivedCount === 0;
    archiveSummary.textContent = `Cockpit archive · ${archivedCount} ${archivedCount === 1 ? 'item' : 'items'}`;
    archiveTickets.replaceChildren(...next.archived.map(renderCard));
}

function beginLaneRename(lane: TaskLane, button: HTMLButtonElement) {
    if (renamingLane) return;
    renamingLane = true;
    let saving = false;
    const input = document.createElement('input');
    input.className = 'lane-input';
    input.value = lane.name;
    input.maxLength = 60;
    input.required = true;
    input.setAttribute(
        'aria-label',
        `Rename ${lane.name}. Press Enter to save or Escape to cancel.`,
    );
    button.replaceWith(input);
    input.focus();
    input.select();

    function finish() {
        renamingLane = false;
        input.replaceWith(button);
        if (snapshot && snapshot.revision !== shownRevision) renderBoard(snapshot);
    }

    input.addEventListener('blur', () => {
        if (!saving) finish();
    });
    input.addEventListener('keydown', async (event) => {
        if (event.isComposing || saving) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            finish();
            button.focus();
            return;
        }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (!input.reportValidity()) return;
        saving = true;
        input.disabled = true;
        try {
            const updated = await request<TaskLane>('PATCH', `/lanes/${lane.id}`, {
                name: input.value,
            });
            button.textContent = updated.name;
            finish();
            const focus = { laneId: lane.id };
            focusBoardControl(focus);
            void refreshBoard(focus);
        } catch (error) {
            showError(boardError, errorMessage(error, 'Could not rename the lane.'));
            input.disabled = false;
            input.focus();
        } finally {
            saving = false;
        }
    });
}

async function refreshBoard(focus?: BoardFocus) {
    const refresh = ++refreshNumber;
    const activeBefore = document.activeElement;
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
            findButton.disabled = false;
            if (
                focus &&
                !dialog.open &&
                (document.activeElement === document.body ||
                    document.activeElement === activeBefore)
            ) {
                focusBoardControl(focus);
            }
        }
    } catch (error) {
        if (refresh === refreshNumber) {
            if (!snapshot) summary.textContent = 'Task board unavailable';
            showError(boardError, errorMessage(error, 'Could not read the board.'));
        }
    } finally {
        if (refresh === refreshNumber) refreshButton.disabled = false;
    }
}

function clearDraftRecovery() {
    recoveredDraft = undefined;
    newButton.textContent = '+ New ticket';
    discardButton.hidden = true;
}

function readDraft(): TicketDraft {
    return { title: title.value, body_md: notes.value, lane_id: laneSelect.value };
}

function ticketPath(key: string) {
    return `/tickets/${encodeURIComponent(key.trim())}`;
}

function populateEditor(ticket?: TaskTicket, draft?: TicketDraft) {
    const fields = ticket ?? draft;
    editedTicket = ticket;
    form.reset();
    title.value = fields?.title ?? '';
    notes.value = fields?.body_md ?? '';
    laneSelect.replaceChildren(
        ...(snapshot?.lanes ?? []).map(({ name, id }) => new Option(name, id)),
    );
    if (fields) laneSelect.value = fields.lane_id;
    ticketHeading.textContent = ticket ? `Edit ${ticket.key}` : 'New ticket';
    dialog.dataset.editing = String(Boolean(ticket));
    ticketStatus.hidden = !ticket;
    resolved.value = ticket?.resolved ? 'resolved' : 'open';
    archived.checked = ticket?.archived ?? false;
    activity.hidden = !ticket;
    activity.open = false;
    events.replaceChildren(
        ...(ticket?.activity ?? []).map((event) => {
            const entry = document.createElement('li');
            const when = new Date(event.created_at).toLocaleString();
            const labels: Record<string, string> = {
                title: 'title',
                body_md: 'notes',
                lane_id: 'lane',
                resolved: 'status',
                archived: 'archive',
            };
            const fields = event.changed_fields.map((field) => labels[field] ?? field).join(', ');
            entry.textContent = `${event.kind === 'created' ? 'Created' : `Updated ${fields}`} · ${when}`;
            return entry;
        }),
    );
    showError(ticketError);
    checkButton.hidden = true;
    reloadButton.hidden = true;
    saveButton.textContent = ticket ? 'Save changes' : 'Create ticket';
    saveButton.disabled = false;
}

async function openTicket(key: string) {
    const currentRequest = ++detailRequest;
    showError(boardError);
    if (!key.trim()) {
        showError(boardError, 'Enter a ticket key such as CPK:42.');
        return;
    }
    try {
        const ticket = await request<TaskTicket>('GET', ticketPath(key));
        if (currentRequest === detailRequest && !dialog.open) {
            populateEditor(ticket);
            dialog.showModal();
            title.focus();
        }
    } catch (error) {
        if (currentRequest === detailRequest) {
            showError(boardError, errorMessage(error, 'Could not open the ticket.'));
        }
    }
}

host.onReady((context) => {
    applyHostReady(context, document.documentElement);
    // The host supplies its chat text size; the board uses its own scale.
    document.documentElement.style.removeProperty('font-size');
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
    detailRequest++;
    populateEditor(undefined, recoveredDraft);
    clearDraftRecovery();
    dialog.showModal();
    title.focus();
});
findButton.addEventListener('click', () => void openTicket(findKey.value));
findKey.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && !findButton.disabled) {
        void openTicket(findKey.value);
    }
});
cancelButton.addEventListener('click', () => dialog.close());
checkButton.addEventListener('click', () => {
    recoveredDraft = readDraft();
    newButton.textContent = 'Resume draft';
    newButton.disabled = true;
    discardButton.hidden = false;
    dialog.close();
    void refreshBoard();
});
discardButton.addEventListener('click', () => {
    clearDraftRecovery();
    newButton.disabled = !snapshot;
    newButton.focus();
});
reloadButton.addEventListener('click', async () => {
    if (!editedTicket || cancelButton.disabled) return;
    cancelButton.disabled = true;
    reloadButton.disabled = true;
    try {
        populateEditor(await request<TaskTicket>('GET', ticketPath(editedTicket.key)));
        title.focus();
    } catch (error) {
        showError(ticketError, errorMessage(error, 'Could not load the latest ticket.'));
    } finally {
        cancelButton.disabled = false;
        reloadButton.disabled = false;
    }
});
dialog.addEventListener('cancel', (event) => {
    if (cancelButton.disabled) event.preventDefault();
});

async function saveTicket() {
    if (saveButton.disabled || !form.reportValidity()) return;
    const draft = readDraft();
    showError(ticketError);
    saveButton.disabled = true;
    cancelButton.disabled = true;
    try {
        if (editedTicket) {
            await request<TaskTicket>('PATCH', ticketPath(editedTicket.key), {
                ...draft,
                expected_row_version: editedTicket.row_version,
                resolved: resolved.value === 'resolved',
                archived: archived.checked,
            });
        } else {
            await request<CreatedTicket>('POST', '/tickets', draft);
        }
        const focus = editedTicket ? { ticketKey: editedTicket.key } : undefined;
        dialog.close();
        void refreshBoard(focus);
    } catch (error) {
        checkButton.hidden = !(error instanceof UnconfirmedCreateError);
        reloadButton.hidden = !(error instanceof TicketChangedError);
        showError(
            ticketError,
            error instanceof TicketChangedError
                ? `${error.message} Load latest to replace your draft.`
                : errorMessage(error, 'Could not save the ticket.'),
        );
    } finally {
        saveButton.disabled = !checkButton.hidden || !reloadButton.hidden;
        cancelButton.disabled = false;
    }
}

// The OpenChamber iframe allows scripts but blocks native form submissions.
saveButton.addEventListener('click', () => void saveTicket());
form.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        void saveTicket();
    }
});
form.addEventListener('submit', (event) => {
    event.preventDefault();
    void saveTicket();
});
