import { connectHost, HostRequestError } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import {
    type BoardCard,
    type CoverageDisplay,
    type CoverageDisplayWindow,
    type CoverageEditState,
    type CoverageReservation,
    type CoverageSetup,
    type CreatedTicket,
    type FleetSnapshot,
    type OnCallReport,
    type OnCallSnapshot,
    PRIORITY_LABELS,
    type Sprint,
    type TaskBoardSnapshot,
    type TaskLane,
    type TaskTicket,
    type TicketComments,
    type TicketLinkInput,
    type TicketSource,
    type WindDownReceipt,
} from '../contracts.ts';
import { connectChatViewer } from './chat-viewer.ts';
import { connectCommentEditor } from './comment-editor.ts';
import { connectCoverageForm } from './coverage-form.ts';
import { connectCoverageSettings } from './coverage-settings.ts';
import { errorMessage, getElement, showError, TicketChangedError } from './dom.ts';
import { connectOnCallView } from './on-call-view.ts';
import { connectRelationshipEditor } from './relationship-editor.ts';
import { connectReportViewer } from './report-viewer.ts';
import { connectSourceEditor } from './source-editor.ts';
import { connectSprintForm } from './sprint-form.ts';
import { connectTagEditor } from './tag-editor.ts';

const host = connectHost();
const board = getElement('board', HTMLElement);
const summary = getElement('summary', HTMLElement);
const sprintButton = getElement('configure-sprint', HTMLButtonElement);
const anotherSprintButton = getElement('create-another-sprint', HTMLButtonElement);
const sprintFilter = getElement('sprint-filter', HTMLSelectElement);
const boardError = getElement('board-error', HTMLElement);
const refreshButton = getElement('refresh', HTMLButtonElement);
const coverageRefreshButton = getElement('refresh-on-call', HTMLButtonElement);
const taskView = getElement('task-view', HTMLElement);
const newButton = getElement('new-ticket', HTMLButtonElement);
const discardButton = getElement('discard-draft', HTMLButtonElement);
const findKey = getElement('find-key', HTMLInputElement);
const findButton = getElement('find-ticket', HTMLButtonElement);
const archive = getElement('ticket-archive', HTMLDetailsElement);
const archiveSummary = getElement('archive-summary', HTMLElement);
const archiveTickets = getElement('archive-tickets', HTMLElement);
const dialog = getElement('ticket-dialog', HTMLDialogElement);
const form = getElement('ticket-form', HTMLFormElement);
const inputs = getElement('ticket-inputs', HTMLFieldSetElement);
const ticketFields = getElement('ticket-fields', HTMLElement);
const toggleDetails = getElement('toggle-ticket-details', HTMLButtonElement);
const disclosureLabel = getElement('ticket-disclosure-label', HTMLElement);
const disclosureSprint = getElement('ticket-disclosure-sprint', HTMLElement);
const ticketHeading = getElement('ticket-heading', HTMLElement);
const title = getElement('ticket-title', HTMLInputElement);
const notes = getElement('ticket-notes', HTMLTextAreaElement);
const notesSection = getElement('ticket-notes-section', HTMLDetailsElement);
const notesPreview = getElement('ticket-notes-preview', HTMLElement);
const notesCount = getElement('ticket-notes-count', HTMLElement);
const linkedWork = getElement('ticket-linked-work', HTMLElement);
const tagFields = getElement('ticket-tags', HTMLElement);
const laneInput = getElement('ticket-lane', HTMLInputElement);
const statusMenu = getElement('ticket-status-menu', HTMLDetailsElement);
const statusValue = getElement('ticket-status-value', HTMLElement);
const statusActions = getElement('ticket-status-actions', HTMLElement);
const laneField = getElement('ticket-lane-field', HTMLElement);
const sprintField = getElement('ticket-sprint-field', HTMLElement);
const sprintSelect = getElement('ticket-sprint', HTMLSelectElement);
const clearSprint = getElement('clear-ticket-sprint', HTMLButtonElement);
const sprintMembership = getElement('ticket-sprint-membership', HTMLElement);
const sprintHeading = getElement('sprint-membership-heading', HTMLElement);
const sprintLabel = getElement('ticket-sprint-label', HTMLElement);
const sprintDates = getElement('ticket-sprint-dates', HTMLElement);
const pastSprints = getElement('past-sprints', HTMLUListElement);
const ticketDetailsHeading = getElement('ticket-details-heading', HTMLElement);
const relationships = getElement('ticket-relationships', HTMLElement);
const relationshipFields = getElement('relationship-fields', HTMLDetailsElement);
const resolved = getElement('ticket-resolved', HTMLInputElement);
const priority = getElement('ticket-priority', HTMLSelectElement);
const archived = getElement('ticket-archived', HTMLInputElement);
const archiveField = getElement('ticket-archive-field', HTMLLabelElement);
const archiveLabel = getElement('ticket-archive-label', HTMLElement);
const activity = getElement('ticket-activity', HTMLDetailsElement);
const events = getElement('ticket-events', HTMLOListElement);
const ticketError = getElement('ticket-error', HTMLElement);
const saveButton = getElement('save-ticket', HTMLButtonElement);
const cancelButton = getElement('cancel-ticket', HTMLButtonElement);
const closeTicketButton = getElement('close-ticket', HTMLButtonElement);
const saveActions = getElement('ticket-save-actions', HTMLElement);
const checkButton = getElement('check-board', HTMLButtonElement);
const reloadButton = getElement('reload-ticket', HTMLButtonElement);
const tagEditor = connectTagEditor();
const sourceEditor = connectSourceEditor((url) => {
    void host.openUrl(url).catch((error) => {
        showError(ticketError, errorMessage(error, 'Could not open the link.'));
    });
});
const relationshipEditor = connectRelationshipEditor((key) => {
    if (canLeaveTicket()) void openTicket(key, true);
});
const showChats = connectChatViewer(host, canLeaveTicket);
const openChat = (id: string) => host.openSession(id);
const commentEditor = connectCommentEditor(
    (key, input) => request<TicketComments>('POST', `${ticketPath(key)}/comments`, input),
    (key) => request<TicketComments>('GET', ticketPath(key)),
    () => void refreshBoard(),
);
const showReport = connectReportViewer(
    (url) => host.openUrl(url),
    openChat,
    (key, input) => request<TicketComments>('POST', `${reportPath(key)}/comments`, input),
    (key) => request<OnCallReport>('GET', reportPath(key)),
    (key, input) => request<OnCallReport>('PATCH', reportPath(key), input),
    () => void onCallView.refreshReports(),
);
const readCoverageSetup = () => request<CoverageSetup>('GET', '/coverage/pending');
const readCoverageReservation = (id: string) =>
    request<CoverageReservation>('GET', `/coverage/${id}`).catch((error) => {
        if (error instanceof ResourceNotFoundError) return null;
        throw error;
    });
const windDownPath = (window: string, shift: number) =>
    `/coverage/${window}/shifts/${shift}/wind-down`;
const { showCoverageControl, openCoverageEdit } = connectCoverageForm({
    readSetup: readCoverageSetup,
    readReservation: readCoverageReservation,
    reserve: (id, draft) => request<CoverageReservation>('POST', '/coverage', { id, ...draft }),
    arm: (id, occurrence) =>
        request<CoverageReservation>('POST', `/coverage/${id}/shifts/${occurrence}`),
    readEdit: (id) => request<CoverageEditState>('GET', `/coverage/${id}/edit`),
    reserveEdit: (id, revision, draft) =>
        request<CoverageEditState>('POST', `/coverage/${id}/edit`, {
            ...draft,
            expected_revision: revision,
        }),
    applyEdit: (id, revision, action) =>
        request<CoverageEditState>('POST', `/coverage/${id}/edit/${revision}/actions/${action}`),
    finalizeEdit: (id, revision) =>
        request<CoverageEditState>('POST', `/coverage/${id}/edit/${revision}/finalize`),
    discardEdit: (id, revision) =>
        request<CoverageEditState>('POST', `/coverage/${id}/edit/${revision}/discard`),
    refreshCoverage: (showOnCall) => onCallView.refreshCoverage(showOnCall),
});
const coverageSettings = connectCoverageSettings({
    openEdit: openCoverageEdit,
    read: readCoverageReservation,
    endShift: (id, shift, revision) =>
        request<WindDownReceipt>('POST', windDownPath(id, shift), { expected_revision: revision }),
    readWindDown: (id, shift) => request<WindDownReceipt>('GET', windDownPath(id, shift)),
    cancel: (id, revision, activeShift) =>
        request<CoverageReservation>('POST', `/coverage/${id}/cancel`, {
            expected_revision: revision,
            active_shift_id: activeShift,
        }),
    disable: (id, occurrence) =>
        request<CoverageReservation>('POST', `/coverage/${id}/shifts/${occurrence}/disable`),
    refresh: () => onCallView.refreshCoverage(),
});
let coverageControlsRequest = 0;
async function updateCoverageControls(coverage: CoverageDisplayWindow | null) {
    const requested = ++coverageControlsRequest;
    coverageSettings.showWindow(coverage);
    const setupState = await readCoverageSetup().catch(() => null);
    if (requested !== coverageControlsRequest) return;
    showCoverageControl(Boolean(coverage), setupState);
    if (setupState)
        coverageSettings.showRecoveries(
            setupState.cancellations,
            setupState.edits ?? [],
            coverage?.id,
        );
}
const onCallView = connectOnCallView(
    () => request<CoverageDisplay>('GET', '/coverage/current'),
    () => request<FleetSnapshot>('GET', '/on-call/workers'),
    (bucket, limit, cursor) =>
        request<OnCallSnapshot>('GET', '/on-call-board', undefined, {
            bucket,
            limit: String(limit),
            ...(cursor ? { cursor } : {}),
        }),
    (key) => request<OnCallReport>('GET', reportPath(key)),
    showReport,
    openChat,
    updateCoverageControls,
);

for (const [rank, label] of Object.entries(PRIORITY_LABELS)) {
    priority.add(new Option(label, rank));
}

interface TicketDraft {
    title: string;
    body_md: string;
    lane_id?: string;
    sprint_id?: number | null;
    remove_sprint_id?: number;
    tags: string[];
    priority_rank: number | null;
    sources: TicketSource[];
    links?: TicketLinkInput[];
}

type BoardFocus = { laneId: string } | { ticketKey: string };

let connected = false;
let snapshot: TaskBoardSnapshot | undefined;
let refreshNumber = 0;
let shownSnapshot: string | undefined;
let renamingLane = false;
let detailRequest = 0;
let editedTicket: TaskTicket | undefined;
let originalDraft: string | undefined;
let recoveredDraft: TicketDraft | undefined;
let originalSprintValue = '';

class UnconfirmedCreateError extends Error {
    constructor() {
        super('Could not confirm the save. Check the board before trying again.');
    }
}

class ResourceNotFoundError extends Error {}
class InvalidTicketDraftError extends Error {}

async function request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    data?: object,
    query?: Record<string, string>,
): Promise<T> {
    const creatingTicket = method === 'POST' && path === '/tickets';
    let result: { status: number; body: string };
    try {
        result = await host.serviceRequest({
            method,
            path,
            ...(data === undefined ? {} : { body: JSON.stringify(data) }),
            ...(query === undefined ? {} : { query }),
        });
    } catch (error) {
        if (error instanceof HostRequestError && error.code === 'NO_SERVICE') {
            throw new Error('Allow the service in Settings → Extensions, then refresh.');
        }
        if (creatingTicket) throw new UnconfirmedCreateError();
        throw new Error('The service did not respond. Try Refresh.');
    }
    if (creatingTicket && result.status >= 500) throw new UnconfirmedCreateError();
    let body: unknown;
    try {
        body = JSON.parse(result.body);
    } catch {
        if (creatingTicket && result.status < 400) throw new UnconfirmedCreateError();
        throw new Error('The service returned an unreadable response.');
    }
    if (result.status >= 400) {
        const message =
            body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
                ? body.error
                : 'Could not complete the request.';
        if (creatingTicket && (result.status === 400 || result.status === 404))
            throw new InvalidTicketDraftError(message);
        if (result.status === 409) throw new TicketChangedError(message);
        if (result.status === 404) throw new ResourceNotFoundError(message);
        throw new Error(message);
    }
    return body as T;
}

function renderCard(ticket: BoardCard, sprint: Sprint | undefined): HTMLElement {
    const card = document.createElement('article');
    card.className = 'ticket';
    const button = document.createElement('button');
    button.className = 'ticket-button';
    button.dataset.ticketKey = ticket.key;
    button.type = 'button';
    const key = document.createElement('span');
    key.className = 'ticket-key';
    key.textContent = ticket.key;
    const header = document.createElement('span');
    header.className = 'ticket-card-header';
    header.append(key);
    const provenance =
        ticket.origin === 'manual' ? 'Created by you' : ticket.origin === 'chat' ? 'From chat' : '';
    if (provenance) {
        const origin = document.createElement('span');
        origin.textContent = provenance;
        header.append(origin);
    }
    const label = document.createElement('span');
    label.className = 'ticket-title';
    label.textContent = ticket.title;
    const title = document.createElement('span');
    title.className = 'ticket-title-row';
    title.append(label);
    const arrow = document.createElement('span');
    arrow.className = 'ticket-chevron';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '›';
    title.append(arrow);
    const metadata = document.createElement('span');
    metadata.className = 'ticket-meta';
    function appendMetadata(text: string, className = '') {
        const item = document.createElement('span');
        if (metadata.childElementCount) {
            const separator = document.createElement('span');
            separator.setAttribute('aria-hidden', 'true');
            separator.textContent = '·';
            item.append(separator);
        }
        item.append(text);
        item.className = className;
        metadata.append(item);
    }
    if (ticket.comment_count)
        appendMetadata(
            `${ticket.comment_count} ${ticket.comment_count === 1 ? 'comment' : 'comments'}`,
        );
    if (ticket.blocked_by) appendMetadata(`Blocked by ${ticket.blocked_by}`);
    const chatLabels = {
        available: 'Chat linked',
        unavailable: 'Chat unavailable',
        deleted: 'Chat deleted',
    };
    if (ticket.chat_availability) appendMetadata(chatLabels[ticket.chat_availability]);
    else if (!ticket.blocked_by) appendMetadata('No chat');
    if (ticket.approval_needed) appendMetadata('Approval needed', 'ticket-approval');
    if (ticket.resolved) appendMetadata('Resolved');
    button.append(header, title, metadata);

    const chips = document.createElement('span');
    chips.className = 'ticket-chips';
    function appendChip(name: string, isSprint = false) {
        const chip = document.createElement('span');
        chip.className = isSprint ? 'ticket-chip sprint' : 'ticket-chip';
        chip.textContent = name;
        chips.append(chip);
    }
    if (sprint && ticket.sprint_ids.includes(sprint.id)) appendChip(sprint.name, true);
    for (const { name } of ticket.tags) appendChip(name);
    if (ticket.priority_rank !== null)
        appendChip(`${PRIORITY_LABELS[ticket.priority_rank]} priority`);
    if (chips.childElementCount) button.append(chips);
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

function snapshotKey(value: TaskBoardSnapshot) {
    const activity = value.active_sprints.map(({ id, day }) => `${id}/${day}`).join(',');
    return `${value.revision}:${value.selected_sprint_id}:${value.selected_tag_id}:${value.selected_priority_rank}:${activity}`;
}

function displayedSprint(value: TaskBoardSnapshot) {
    return value.sprints.find(
        ({ id }) => id === (value.selected_sprint_id ?? value.active_sprint_id),
    );
}

function renderSprintSummary(next: TaskBoardSnapshot, sprint: Sprint | undefined) {
    sprintButton.textContent = sprint ? 'Edit sprint' : 'Set sprint';
    sprintButton.disabled = false;
    anotherSprintButton.hidden = !sprint;
    sprintFilter.hidden = next.sprints.length === 0;
    sprintFilter.replaceChildren(
        new Option('All work', ''),
        ...next.sprints.map(({ name, id }) => new Option(name, String(id))),
    );
    sprintFilter.value = String(next.selected_sprint_id ?? '');
    sprintFilter.disabled = false;
    if (sprint) {
        const activity = next.active_sprints.find(({ id }) => id === sprint.id);
        const day = activity ? ` · day ${activity.day} of ${activity.length}` : '';
        const counts =
            next.selected_sprint_id === null
                ? `${next.open_in_sprint} in ${sprint.name} · ${next.open_outside_sprint} outside this sprint`
                : `${next.open_in_sprint} open sprint ${next.open_in_sprint === 1 ? 'ticket' : 'tickets'}`;
        summary.textContent = `${sprint.name}${day} · ${counts}`;
        summary.title = `${sprint.starts_on} – ${sprint.ends_on} · ${sprint.timezone}`;
    } else {
        summary.textContent = 'No active sprint';
        summary.removeAttribute('title');
    }
}

function renderBoard(next: TaskBoardSnapshot) {
    if (renamingLane) return;
    shownSnapshot = snapshotKey(next);
    const sprint = displayedSprint(next);
    renderSprintSummary(next, sprint);
    const ticketsByLane = new Map<string, BoardCard[]>(next.lanes.map((lane) => [lane.id, []]));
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
        column.append(...tickets.map((ticket) => renderCard(ticket, sprint)));

        return column;
    });
    board.replaceChildren(...lanes);
    const archivedCount = next.archived.length;
    archive.hidden = archivedCount === 0;
    archiveSummary.textContent = `Archive · ${archivedCount} ${archivedCount === 1 ? 'item' : 'items'}`;
    archiveTickets.replaceChildren(...next.archived.map((ticket) => renderCard(ticket, sprint)));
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
        if (snapshot && snapshotKey(snapshot) !== shownSnapshot) renderBoard(snapshot);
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
    const checkingDraft = recoveredDraft !== undefined && newButton.disabled;
    refreshButton.disabled = true;
    showError(boardError);
    try {
        const query =
            !checkingDraft && sprintFilter.value ? { sprint_id: sprintFilter.value } : undefined;
        const result = await request<TaskBoardSnapshot>('GET', '/task-board', undefined, query);
        if (refresh !== refreshNumber) return false;
        if (!snapshot || snapshotKey(result) !== snapshotKey(snapshot)) {
            snapshot = result;
            renderBoard(result);
        }
        if (checkingDraft) sprintFilter.value = '';
        newButton.disabled = false;
        findButton.disabled = false;
        if (
            focus &&
            !dialog.open &&
            (document.activeElement === document.body || document.activeElement === activeBefore)
        ) {
            focusBoardControl(focus);
        }
        return true;
    } catch (error) {
        if (refresh === refreshNumber) {
            if (!snapshot) summary.textContent = 'Task Board unavailable';
            sprintFilter.value = String(snapshot?.selected_sprint_id ?? '');
            showError(boardError, errorMessage(error, 'Could not read the board.'));
        }
        return false;
    } finally {
        if (refresh === refreshNumber) refreshButton.disabled = false;
    }
}

function setRecoveredDraft(draft?: TicketDraft) {
    recoveredDraft = draft;
    newButton.textContent = draft ? 'Resume draft' : '+ New item';
    discardButton.hidden = !draft;
}

function readDraft(): TicketDraft {
    const draft: TicketDraft = {
        title: title.value,
        body_md: notes.value,
        tags: tagEditor.values(),
        priority_rank: priority.value ? Number(priority.value) : null,
        sources: sourceEditor.values(),
    };
    if (editedTicket) {
        draft.lane_id = laneInput.value;
        draft.links = relationshipEditor.values();
    }
    const selection = sprintSelect.value;
    if (editedTicket && selection === originalSprintValue) return draft;
    draft.sprint_id = selection ? Number(selection) : null;
    if (editedTicket && originalSprintValue && !selection) {
        draft.remove_sprint_id = Number(originalSprintValue);
    }
    return draft;
}

function ticketPath(key: string) {
    return `/tickets/${encodeURIComponent(key.trim())}`;
}

function reportPath(key: string) {
    return `/on-call/reports/${encodeURIComponent(key.trim())}`;
}

function draftSignature() {
    return JSON.stringify([readDraft(), resolved.value, archived.checked]);
}

function hasTicketEdits() {
    return (
        originalDraft !== draftSignature() ||
        tagEditor.hasPending() ||
        sourceEditor.hasPending() ||
        relationshipEditor.hasPending()
    );
}

function showSaveActions() {
    saveActions.hidden = Boolean(editedTicket) && !hasTicketEdits() && reloadButton.hidden;
}

function showNotesPreview() {
    const lines = notes.value.trim().split(/\r?\n/);
    const firstLine = lines[0];
    notesPreview.textContent = editedTicket && firstLine ? ` · ${firstLine}` : '';
    notesCount.textContent =
        editedTicket && firstLine ? `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}` : '';
}

const sprintDateFormat = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
});

function sprintDateRange(sprint: Sprint) {
    const start = new Date(`${sprint.starts_on}T00:00:00Z`);
    const end = new Date(`${sprint.ends_on}T00:00:00Z`);
    const currentYear = new Date().getFullYear();
    if (end.getUTCFullYear() < currentYear) {
        return new Intl.DateTimeFormat(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'UTC',
        }).formatRange(start, end);
    }
    if (start.getUTCFullYear() !== end.getUTCFullYear())
        return `${sprintDateFormat.format(start)} – ${sprintDateFormat.format(end)}`;
    return sprintDateFormat.formatRange(start, end);
}

function sprintPhase(sprint: Sprint, today: Date) {
    const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: sprint.timezone }).format(today);
    if (localDay < sprint.starts_on) return 'Upcoming';
    if (localDay > sprint.ends_on) return 'Past';
    return 'Current';
}

function renderSprintMembership() {
    const id = Number(sprintSelect.value);
    const selected = editedTicket && snapshot?.sprints.find((sprint) => sprint.id === id);
    const now = new Date();
    function row(sprint: Sprint, label: string, dateText: string) {
        const name = document.createElement('span');
        name.textContent = label;
        const detail = document.createElement('span');
        detail.className = 'sprint-row-detail';
        detail.textContent = dateText;
        detail.title = `${sprint.starts_on} – ${sprint.ends_on} · ${sprint.timezone}`;
        return [name, detail];
    }
    sprintDates.hidden = !selected;
    sprintDates.replaceChildren(
        ...(selected ? row(selected, sprintDateRange(selected), sprintPhase(selected, now)) : []),
    );
    const removed = id ? 0 : Number(originalSprintValue);
    const otherSprints =
        editedTicket?.sprints.filter((sprint) => sprint.id !== id && sprint.id !== removed) ?? [];
    pastSprints.hidden = otherSprints.length === 0;
    pastSprints.replaceChildren(
        ...otherSprints.map((sprint) => {
            const item = document.createElement('li');
            item.className = 'sprint-membership-row';
            item.append(
                ...row(
                    sprint,
                    `${sprintPhase(sprint, now)}: ${sprint.name}`,
                    sprintDateRange(sprint),
                ),
            );
            return item;
        }),
    );
}

function canLeaveTicket() {
    if (cancelButton.disabled) return false;
    if (!hasTicketEdits() && !commentEditor.hasPending()) {
        return true;
    }
    showError(ticketError, 'Save or cancel your changes before opening the linked ticket.');
    return false;
}

function renderTicketStatus() {
    const isResolved = resolved.value === 'resolved';
    const lanes = snapshot?.lanes ?? [];
    const lane = lanes.find(({ id }) => id === laneInput.value);
    statusValue.textContent = `${lane?.name ?? 'Unknown lane'}${isResolved ? ' · Resolved' : ''}`;

    function action(label: string, apply: () => void) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', () => {
            apply();
            statusMenu.open = false;
            renderTicketStatus();
            statusValue.focus();
            showSaveActions();
        });
        return button;
    }
    const laneButtons = lanes.map(({ id, name }) => {
        const button = action(name, () => {
            laneInput.value = id;
        });
        if (id === laneInput.value) button.setAttribute('aria-current', 'true');
        return button;
    });
    const resolution = action(isResolved ? 'Reopen item' : 'Mark resolved', () => {
        resolved.value = isResolved ? 'open' : 'resolved';
    });
    resolution.className = 'ticket-resolution-action';
    statusActions.replaceChildren(...laneButtons, resolution);
}

function showNewTicketDetails(open: boolean) {
    ticketFields.hidden = !open;
    toggleDetails.setAttribute('aria-expanded', String(open));
    disclosureLabel.textContent = open ? 'Hide details' : 'Add details';
    disclosureSprint.textContent =
        open || !sprintSelect.value ? '' : (sprintSelect.selectedOptions[0]?.text ?? '');
    disclosureSprint.hidden = !disclosureSprint.textContent;
}

function populateEditor(ticket?: TaskTicket, draft?: TicketDraft) {
    const fields = ticket ?? draft;
    editedTicket = ticket;
    form.reset();
    title.value = fields?.title ?? '';
    notes.value = fields?.body_md ?? '';
    notesSection.open = !ticket;
    showNotesPreview();
    sourceEditor.set(ticket?.sources ?? draft?.sources ?? []);
    relationships.hidden = !ticket;
    relationshipEditor.set(ticket?.links ?? [], ticket?.key);
    relationshipFields.open = false;
    showChats(ticket?.sessions ?? []);
    commentEditor.set(ticket?.key, ticket);
    priority.value = String(fields?.priority_rank ?? '');
    tagEditor.set(ticket?.tags.map(({ name }) => name) ?? draft?.tags ?? [], Boolean(ticket));
    laneField.hidden = !ticket;
    resolved.value = ticket?.resolved ? 'resolved' : 'open';
    statusMenu.open = false;
    if (ticket) {
        laneInput.value = ticket.lane_id;
        renderTicketStatus();
    }
    const available = snapshot?.sprints ?? [];
    sprintSelect.replaceChildren(
        new Option('No sprint', ''),
        ...available.map(({ name, id }) => new Option(name, String(id))),
    );
    const selected = snapshot?.selected_sprint_id;
    const activeSprintId = snapshot?.active_sprints.some(({ id }) => id === selected)
        ? selected
        : snapshot?.active_sprint_id;
    const currentSprintId = ticket
        ? (ticket.sprints.find(({ id }) => id === activeSprintId)?.id ?? null)
        : draft
          ? (draft.sprint_id ?? null)
          : activeSprintId;
    originalSprintValue = String(currentSprintId ?? '');
    sprintSelect.value = originalSprintValue;
    sprintField.hidden = available.length === 0;
    sprintMembership.hidden = available.length === 0;
    sprintHeading.hidden = !ticket;
    sprintLabel.textContent = ticket ? 'Current sprint' : 'Sprint';
    clearSprint.hidden = Boolean(ticket);
    clearSprint.disabled = !sprintSelect.value;
    renderSprintMembership();
    ticketHeading.textContent = ticket?.key ?? 'New ticket';
    dialog.dataset.editing = String(Boolean(ticket));
    toggleDetails.hidden = Boolean(ticket);
    if (ticket) {
        notesSection.before(linkedWork);
        tagFields.after(sprintMembership);
        ticketFields.hidden = false;
    } else {
        ticketFields.append(linkedWork);
        tagFields.before(sprintMembership);
        showNewTicketDetails(
            Boolean(
                draft &&
                    (draft.body_md ||
                        draft.priority_rank ||
                        draft.tags.length ||
                        draft.sources.length),
            ),
        );
    }
    ticketDetailsHeading.hidden = !ticket;
    closeTicketButton.hidden = !ticket;
    archiveField.hidden = !ticket;
    archived.checked = ticket?.archived ?? false;
    archiveLabel.textContent = archived.checked ? 'Restore item' : 'Archive item';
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
                sprint_id: 'sprint',
                tags: 'tags',
                priority_rank: 'priority',
                sources: 'linked work',
                links: 'relationships',
                sessions: 'linked chats',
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
    originalDraft = ticket ? draftSignature() : undefined;
    showSaveActions();
}

async function openTicket(key: string, fromRelationship = false) {
    const currentRequest = ++detailRequest;
    const errorTarget = fromRelationship ? ticketError : boardError;
    showError(errorTarget);
    if (!key.trim()) {
        showError(errorTarget, 'Enter a ticket key such as CPK:42.');
        return;
    }
    try {
        const ticket = await request<TaskTicket>('GET', ticketPath(key)).catch((error) => {
            if (!(error instanceof ResourceNotFoundError)) throw error;
            return request<OnCallReport>('GET', reportPath(key));
        });
        if (
            currentRequest === detailRequest &&
            (fromRelationship ? dialog.open && canLeaveTicket() : !dialog.open)
        ) {
            if ('bucket' in ticket) {
                showReport(ticket);
                return;
            }
            populateEditor(ticket);
            if (!dialog.open) dialog.showModal();
            closeTicketButton.focus();
        }
    } catch (error) {
        if (currentRequest === detailRequest) {
            showError(
                errorTarget,
                error instanceof ResourceNotFoundError
                    ? 'Ticket not found.'
                    : errorMessage(error, 'Could not open the ticket.'),
            );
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
        void onCallView.refreshCoverage();
    }
});
const showSprintForm = connectSprintForm(async (sprint, draft) => {
    if (!sprint) await request<Sprint>('POST', '/sprints', draft);
    else
        await request<Sprint>('PATCH', `/sprints/${sprint.id}`, {
            ...draft,
            expected_row_version: sprint.row_version,
        });
    void refreshBoard();
});
sprintFilter.addEventListener('change', () => void refreshBoard());
sprintButton.addEventListener('click', () => {
    if (!snapshot) return;
    ++detailRequest;
    showSprintForm(displayedSprint(snapshot), snapshot.sprints.length + 1, sprintButton);
});
anotherSprintButton.addEventListener('click', () => {
    if (!snapshot) return;
    ++detailRequest;
    showSprintForm(undefined, snapshot.sprints.length + 1, anotherSprintButton);
});
statusMenu.addEventListener('focusout', (event) => {
    if (!statusMenu.contains(event.relatedTarget as Node | null)) statusMenu.open = false;
});
statusMenu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !statusMenu.open) return;
    event.preventDefault();
    statusMenu.open = false;
    statusValue.focus();
});
sprintSelect.addEventListener('change', () => {
    clearSprint.disabled = !sprintSelect.value;
    renderSprintMembership();
});
clearSprint.addEventListener('click', () => {
    sprintSelect.value = '';
    clearSprint.disabled = true;
    sprintSelect.focus();
});
document.addEventListener('visibilitychange', () => {
    if (connected && document.visibilityState === 'visible') {
        void refreshBoard();
        void onCallView.refreshCoverage();
    }
});
window.setInterval(() => {
    if (
        connected &&
        document.visibilityState === 'visible' &&
        !refreshButton.disabled &&
        !renamingLane
    ) {
        void refreshBoard();
        void onCallView.refreshCoverage();
    }
}, 60_000);
const refreshControls = [refreshButton, coverageRefreshButton];
const refreshOutlines = new ResizeObserver((entries) => {
    for (const {
        target,
        contentRect: { width, height },
    } of entries) {
        const inset = 1.25;
        if (width <= inset * 2 || height <= inset * 2) continue;
        const right = width - inset;
        const bottom = height - inset;
        const radius = Math.min(5, width / 2 - inset, height / 2 - inset);
        const corner = `A ${radius} ${radius} 0 0 0`;
        target.querySelector('path')?.setAttribute(
            'd',
            `M ${width / 2} ${bottom} H ${right - radius}
             ${corner} ${right} ${bottom - radius} V ${inset + radius}
             ${corner} ${right - radius} ${inset} H ${inset + radius}
             ${corner} ${inset} ${inset + radius} V ${bottom - radius}
             ${corner} ${inset + radius} ${bottom} Z`,
        );
    }
});
let manualRefreshPending = false;
async function refreshManually() {
    if (manualRefreshPending) return;
    manualRefreshPending = true;
    for (const button of refreshControls) button.setAttribute('aria-disabled', 'true');
    try {
        await Promise.all([
            new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
            taskView.hidden ? undefined : refreshBoard(),
            onCallView.refreshCoverage(),
        ]);
    } finally {
        for (const button of refreshControls) button.removeAttribute('aria-disabled');
        manualRefreshPending = false;
    }
}
for (const button of refreshControls) {
    const outline = button.querySelector('.refresh-outline');
    if (outline) refreshOutlines.observe(outline);
    button.addEventListener('click', () => void refreshManually());
}
newButton.addEventListener('click', async () => {
    if (!snapshot) return;
    const opening = ++detailRequest;
    if (!recoveredDraft) {
        newButton.disabled = true;
        if (!(await refreshBoard()) || opening !== detailRequest || dialog.open) return;
    }
    populateEditor(undefined, recoveredDraft);
    setRecoveredDraft();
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
closeTicketButton.addEventListener('click', () => {
    if (!cancelButton.disabled) dialog.close();
});
archived.addEventListener('change', () => {
    archiveLabel.textContent = archived.checked ? 'Restore item' : 'Archive item';
});
notes.addEventListener('input', showNotesPreview);
toggleDetails.addEventListener('click', () => showNewTicketDetails(ticketFields.hidden));
form.addEventListener(
    'invalid',
    (event) => {
        if (
            ticketFields.hidden &&
            event.target instanceof HTMLElement &&
            ticketFields.contains(event.target)
        )
            showNewTicketDetails(true);
    },
    true,
);
form.addEventListener('input', showSaveActions);
form.addEventListener('change', showSaveActions);
form.addEventListener('click', showSaveActions);
checkButton.addEventListener('click', () => {
    if (!sourceEditor.applyPending()) return;
    setRecoveredDraft(readDraft());
    newButton.disabled = true;
    dialog.close();
    void refreshBoard();
});
discardButton.addEventListener('click', () => {
    setRecoveredDraft();
    newButton.disabled = !snapshot;
    newButton.focus();
});
reloadButton.addEventListener('click', async () => {
    if (!editedTicket || cancelButton.disabled) return;
    if (commentEditor.hasPending())
        return showError(ticketError, 'Post or clear your comment draft first.');
    ++detailRequest;
    cancelButton.disabled = true;
    reloadButton.disabled = true;
    inputs.disabled = true;
    statusMenu.inert = true;
    commentEditor.setBusy(true);
    try {
        populateEditor(await request<TaskTicket>('GET', ticketPath(editedTicket.key)));
        title.focus();
    } catch (error) {
        showError(ticketError, errorMessage(error, 'Could not load the latest ticket.'));
    } finally {
        cancelButton.disabled = false;
        reloadButton.disabled = false;
        inputs.disabled = false;
        statusMenu.inert = false;
        commentEditor.setBusy(false);
    }
});
dialog.addEventListener('cancel', (event) => {
    if (cancelButton.disabled) event.preventDefault();
});

async function saveTicket() {
    if (saveButton.disabled) return;
    if (commentEditor.hasPending())
        return showError(ticketError, 'Post or clear your comment draft first.');
    if (
        !sourceEditor.applyPending() ||
        (editedTicket && !relationshipEditor.applyPending()) ||
        !form.reportValidity() ||
        !tagEditor.addPending()
    )
        return;
    const draft = readDraft();
    showError(ticketError);
    saveButton.disabled = true;
    cancelButton.disabled = true;
    inputs.disabled = true;
    statusMenu.inert = true;
    commentEditor.setBusy(true);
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
            if (sprintFilter.value && sprintFilter.value !== String(draft.sprint_id ?? '')) {
                sprintFilter.value = '';
            }
        }
        const focus = editedTicket ? { ticketKey: editedTicket.key } : undefined;
        dialog.close();
        void refreshBoard(focus);
    } catch (error) {
        checkButton.hidden = !(error instanceof UnconfirmedCreateError);
        reloadButton.hidden = !(error instanceof TicketChangedError);
        if (ticketFields.hidden && draft.title.trim() && error instanceof InvalidTicketDraftError)
            showNewTicketDetails(true);
        showError(
            ticketError,
            error instanceof TicketChangedError
                ? `${error.message} Load latest to replace your draft.`
                : errorMessage(error, 'Could not save the ticket.'),
        );
    } finally {
        saveButton.disabled = !checkButton.hidden || !reloadButton.hidden;
        cancelButton.disabled = false;
        inputs.disabled = false;
        statusMenu.inert = false;
        commentEditor.setBusy(false);
        showSaveActions();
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
