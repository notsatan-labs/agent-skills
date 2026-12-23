import { MAX_TICKET_SOURCES, SOURCE_LABELS, type TicketSource } from '../contracts.ts';
import { normalizeSourceUrl } from '../source-url.ts';
import { getElement } from './dom.ts';

export function connectSourceEditor(openUrl: (url: string) => void) {
    const list = getElement('ticket-sources', HTMLUListElement);
    const fields = getElement('source-fields', HTMLDetailsElement);
    const summary = getElement('source-summary', HTMLElement);
    const kind = getElement('source-kind', HTMLSelectElement);
    const url = getElement('source-url', HTMLInputElement);
    const title = getElement('source-title', HTMLInputElement);
    const context = getElement('source-context', HTMLInputElement);
    const save = getElement('save-source', HTMLButtonElement);
    let sources: TicketSource[] = [];
    let editing: TicketSource | undefined;

    for (const [value, label] of Object.entries(SOURCE_LABELS)) {
        kind.add(new Option(label, value));
    }

    function resetFields() {
        editing = undefined;
        kind.value = 'jira';
        url.value = '';
        title.value = '';
        context.value = '';
        url.setCustomValidity('');
        summary.textContent = 'Add link';
        fields.open = false;
    }

    function render() {
        list.hidden = sources.length === 0;
        list.replaceChildren(
            ...sources.map((source) => {
                const row = document.createElement('li');
                const badge = document.createElement('span');
                badge.className = 'source-kind-badge';
                badge.textContent = SOURCE_LABELS[source.kind];
                const info = document.createElement('div');
                info.className = 'source-info';
                const label = source.title ?? source.url;
                const open = document.createElement('button');
                open.type = 'button';
                open.className = 'text-control source-open';
                open.textContent = label;
                open.title = source.url;
                open.addEventListener('click', () => openUrl(source.url));
                const meta = document.createElement('p');
                const site = new URL(source.url).hostname;
                meta.className = 'source-meta';
                const kindLabel = document.createElement('span');
                kindLabel.className = 'source-kind-inline';
                kindLabel.textContent = `${SOURCE_LABELS[source.kind]} · `;
                meta.append(kindLabel, source.context ?? site);
                if (source.context) {
                    const siteLabel = document.createElement('span');
                    siteLabel.className = 'source-site';
                    siteLabel.textContent = ` · ${site}`;
                    meta.append(siteLabel);
                }
                info.append(open, meta);

                const edit = document.createElement('button');
                edit.type = 'button';
                edit.textContent = 'Edit';
                edit.setAttribute('aria-label', `Edit ${label}`);
                edit.addEventListener('click', () => {
                    if (editing !== source) {
                        if (!applyPending()) return;
                        editing = sources.find(({ url }) => url === source.url);
                        if (!editing) return;
                        kind.value = editing.kind;
                        url.value = editing.url;
                        title.value = editing.title ?? '';
                        context.value = editing.context ?? '';
                        summary.textContent = 'Edit link';
                    }
                    fields.open = true;
                    url.focus();
                });
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.textContent = 'Remove';
                remove.setAttribute('aria-label', `Remove ${label}`);
                remove.addEventListener('click', () => {
                    sources = sources.filter((other) => other !== source);
                    url.setCustomValidity('');
                    if (editing === source) resetFields();
                    render();
                    summary.focus();
                });
                const controls = document.createElement('div');
                controls.className = 'source-controls';
                controls.append(edit, remove);
                row.append(badge, info, controls);
                return row;
            }),
        );
    }

    function applyPending(): boolean {
        const value = url.value.trim();
        if (!hasPending()) return true;
        const sourceKind = kind.value as TicketSource['kind'];
        const normalized = normalizeSourceUrl(value, sourceKind);
        if (!normalized) {
            return linkError(
                'Enter an HTTP or HTTPS URL without credentials (at most 2,048 characters).',
            );
        }
        const existing = sources.find((source) => source.url === normalized);
        if (existing && existing !== editing)
            return linkError('This link is already on the ticket.');
        const original = editing ? sources.indexOf(editing) : -1;
        if (original === -1 && sources.length === MAX_TICKET_SOURCES) {
            return linkError(`Use at most ${MAX_TICKET_SOURCES} linked work items.`);
        }
        const source = {
            kind: sourceKind,
            url: normalized,
            title: title.value.trim() || null,
            context: context.value.trim() || null,
        };
        if (original === -1) sources.push(source);
        else sources[original] = source;
        resetFields();
        render();
        return true;
    }

    function linkError(message: string) {
        url.setCustomValidity(message);
        fields.open = true;
        return url.reportValidity();
    }

    function hasPending() {
        return Boolean(editing || url.value.trim() || title.value.trim() || context.value.trim());
    }

    fields.addEventListener('input', () => url.setCustomValidity(''));
    fields.addEventListener('keydown', (event) => {
        if (
            event.key === 'Enter' &&
            !event.isComposing &&
            event.target instanceof HTMLInputElement
        ) {
            event.preventDefault();
            event.stopPropagation();
            save.click();
        }
    });
    save.addEventListener('click', () => {
        if (applyPending()) summary.focus();
    });

    return {
        set(values: TicketSource[]) {
            sources = [...values];
            resetFields();
            render();
        },
        values: () => [...sources],
        hasPending,
        applyPending,
    };
}
