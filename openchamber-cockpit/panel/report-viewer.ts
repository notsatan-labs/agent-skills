import {
    type OnCallReport,
    PRIORITY_LABELS,
    RELATION_LABELS,
    SOURCE_LABELS,
    type TicketComments,
} from '../contracts.ts';
import { connectCommentEditor } from './comment-editor.ts';
import {
    errorMessage,
    getElement,
    originPill,
    populateSelect,
    showError,
    TicketChangedError,
} from './dom.ts';

type ReportFields = Pick<
    OnCallReport,
    'title' | 'body_md' | 'bucket' | 'report_status' | 'priority_rank' | 'resolved' | 'archived'
>;

export function connectReportViewer(
    openUrl: (url: string) => Promise<void>,
    openChat: (id: string) => Promise<void>,
    changeComment: (key: string, input: Record<string, unknown>) => Promise<TicketComments>,
    readReport: (key: string) => Promise<OnCallReport>,
    updateReport: (key: string, input: Record<string, unknown>) => Promise<OnCallReport>,
    onChanged: () => void,
) {
    const dialog = getElement('report-dialog', HTMLDialogElement);
    const heading = getElement('report-heading', HTMLElement);
    const summary = getElement('report-summary', HTMLElement);
    const notes = getElement('report-notes', HTMLElement);
    const sources = getElement('report-sources', HTMLUListElement);
    const links = getElement('report-links', HTMLUListElement);
    const error = getElement('report-error', HTMLElement);
    const editStatus = getElement('report-edit-status', HTMLElement);
    const form = getElement('report-edit-fields', HTMLFormElement);
    const fields = getElement('report-edit-controls', HTMLFieldSetElement);
    const titleInput = getElement('report-edit-title', HTMLInputElement);
    const bodyInput = getElement('report-edit-notes', HTMLTextAreaElement);
    const priority = getElement('report-edit-priority', HTMLSelectElement);
    const bucket = form.elements.namedItem('bucket') as HTMLSelectElement;
    const status = form.elements.namedItem('report_status') as HTMLSelectElement;
    const resolved = form.elements.namedItem('resolved') as HTMLInputElement;
    const archived = form.elements.namedItem('archived') as HTMLInputElement;
    const actions = getElement('report-view-actions', HTMLElement);
    const openOriginal = getElement('open-report-chat', HTMLButtonElement);
    const edit = getElement('edit-report', HTMLButtonElement);
    const cancel = getElement('cancel-report-edit', HTMLButtonElement);
    const save = getElement('save-report', HTMLButtonElement);
    const reload = getElement('reload-report', HTMLButtonElement);
    const comments = connectCommentEditor(changeComment, readReport, onChanged, 'report-');
    let restoreFocus: (() => void) | undefined;
    let current: OnCallReport | undefined;
    let saving = false;
    populateSelect(priority, Object.entries(PRIORITY_LABELS));
    getElement('close-report', HTMLButtonElement).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        current = undefined;
        restoreFocus?.();
        restoreFocus = undefined;
    });

    function render(report: OnCallReport) {
        current = report;
        openOriginal.hidden = !/^ses_[a-z0-9_-]{1,120}$/i.test(report.creator);
        heading.textContent = `${report.key} · ${report.title}`;
        const pill = originPill(report.origin);
        const summaryText = [
            report.archived
                ? 'Archived'
                : report.bucket === 'attention'
                  ? 'Needs your attention'
                  : 'Reports Backlog',
            report.report_status === 'fyi' ? 'FYI' : 'Action required',
            report.resolved ? 'Resolved' : 'Open',
            report.priority_rank && `${PRIORITY_LABELS[report.priority_rank]} priority`,
        ]
            .filter(Boolean)
            .join(' · ');
        summary.replaceChildren(...(pill ? [pill, ' ', summaryText] : [summaryText]));
        notes.textContent = report.body_md;
        notes.hidden = !form.hidden || !report.body_md;
        sources.hidden = report.sources.length === 0;
        sources.replaceChildren(
            ...report.sources.map((source) => {
                const row = document.createElement('li');
                const open = document.createElement('button');
                open.type = 'button';
                open.className = 'text-control source-open';
                open.textContent = `${SOURCE_LABELS[source.kind]} · ${source.title ?? source.url}`;
                open.title = source.url;
                open.addEventListener('click', () => {
                    void openUrl(source.url).catch((failure) =>
                        showError(error, errorMessage(failure, 'Could not open the link.')),
                    );
                });
                row.append(open);
                return row;
            }),
        );
        links.hidden = report.links.length === 0;
        links.replaceChildren(
            ...report.links.map((link) => {
                const row = document.createElement('li');
                row.textContent = `${RELATION_LABELS[link.kind]} ${link.key} · ${link.title}`;
                return row;
            }),
        );
    }

    function setFormVisible(visible: boolean) {
        if (visible || !form.hidden) comments.setBusy(visible);
        form.hidden = !visible;
        actions.hidden = visible;
        notes.hidden = visible || !current?.body_md;
        reload.hidden = true;
        save.disabled = false;
        showError(editStatus);
    }

    function populate(values: ReportFields) {
        titleInput.value = values.title;
        bodyInput.value = values.body_md;
        bucket.value = values.bucket;
        status.value = values.report_status;
        priority.value = values.priority_rank?.toString() ?? '';
        resolved.checked = values.resolved;
        archived.checked = values.archived;
    }

    function changesFrom(report: OnCallReport): Partial<ReportFields> {
        const draft: ReportFields = {
            title: titleInput.value.trim(),
            body_md: bodyInput.value,
            bucket: bucket.value === 'attention' ? 'attention' : 'backlog',
            report_status: status.value === 'action_required' ? 'action_required' : 'fyi',
            priority_rank: priority.value
                ? (Number(priority.value) as ReportFields['priority_rank'])
                : null,
            resolved: resolved.checked,
            archived: archived.checked,
        };
        const body = report.body_md.replace(/\r\n?/g, '\n');
        return Object.fromEntries(
            Object.entries(draft).filter(
                ([key, value]) =>
                    (key === 'body_md' ? body : report[key as keyof ReportFields]) !== value,
            ),
        );
    }

    function finishEdit() {
        setFormVisible(false);
        showError(error);
        edit.focus();
    }

    openOriginal.addEventListener('click', async () => {
        const report = current;
        if (!report || openOriginal.hidden || !form.hidden) return;
        if (comments.hasPending()) {
            showError(error, 'Finish or discard your comment before opening the chat.');
            return;
        }
        showError(error);
        openOriginal.disabled = true;
        try {
            await openChat(report.creator);
        } catch (failure) {
            if (current === report && dialog.open)
                showError(error, errorMessage(failure, 'Could not open the original chat.'));
        } finally {
            openOriginal.disabled = false;
        }
    });

    edit.addEventListener('click', async () => {
        const opened = current;
        if (!opened) return;
        if (comments.isBusy()) {
            showError(error, 'Wait for the comment action to finish.');
            return;
        }
        comments.setBusy(true);
        edit.disabled = true;
        try {
            const latest = await readReport(opened.key);
            if (!dialog.open || current !== opened) return;
            comments.refresh(latest);
            render(latest);
            populate(latest);
            setFormVisible(true);
            showError(error);
            titleInput.focus();
        } catch (failure) {
            if (current === opened)
                showError(error, errorMessage(failure, 'Could not open the report for editing.'));
        } finally {
            if (current === opened && form.hidden) comments.setBusy(false);
            edit.disabled = false;
        }
    });
    form.addEventListener('submit', (event) => event.preventDefault());
    save.addEventListener('click', async () => {
        if (!current || saving || save.disabled || !form.reportValidity()) return;
        const base = current;
        const changes = changesFrom(base);
        saving = true;
        fields.disabled = true;
        save.disabled = true;
        cancel.disabled = true;
        showError(error);
        showError(editStatus);
        try {
            if (Object.keys(changes).length) {
                const saved = await updateReport(base.key, {
                    ...changes,
                    expected_detail_revision: base.detail_revision,
                });
                render(saved);
                comments.refresh(saved);
                onChanged();
            }
            finishEdit();
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not save the report.'));
            reload.hidden = !(failure instanceof TicketChangedError);
        } finally {
            saving = false;
            fields.disabled = false;
            cancel.disabled = false;
            save.disabled = !reload.hidden;
            if (!form.hidden) (reload.hidden ? save : reload).focus();
        }
    });
    reload.addEventListener('click', async () => {
        if (!current || saving) return;
        const base = current;
        const draft = changesFrom(base);
        saving = true;
        fields.disabled = true;
        reload.disabled = true;
        cancel.disabled = true;
        try {
            const saved = await readReport(base.key);
            render(saved);
            comments.refresh(saved);
            populate({ ...saved, ...draft });
            reload.hidden = true;
            save.disabled = false;
            showError(error);
            showError(editStatus, 'Latest report loaded. Review your draft before saving.');
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not load the latest report.'));
        } finally {
            saving = false;
            fields.disabled = false;
            reload.disabled = false;
            cancel.disabled = false;
            (reload.hidden ? titleInput : reload).focus();
        }
    });
    cancel.addEventListener('click', finishEdit);
    function handleEditEscape(event: Event) {
        if (form.hidden) return;
        event.preventDefault();
        if (saving) return;
        if (current && Object.keys(changesFrom(current)).length) {
            showError(editStatus, 'Use Cancel to discard the unsaved changes.');
            cancel.focus();
            return;
        }
        finishEdit();
    }
    dialog.addEventListener('cancel', (event) => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') handleEditEscape(event);
    });

    return (report: OnCallReport, returnFocus?: () => void) => {
        if (dialog.open && !form.hidden) return;
        restoreFocus = returnFocus;
        setFormVisible(false);
        comments.set(report.key, report);
        render(report);
        showError(error);
        if (!dialog.open) dialog.showModal();
    };
}
