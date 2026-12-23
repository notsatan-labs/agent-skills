import {
    type OnCallReport,
    PRIORITY_LABELS,
    RELATION_LABELS,
    SOURCE_LABELS,
    type TicketComments,
} from '../contracts.ts';
import { connectCommentEditor } from './comment-editor.ts';
import { errorMessage, getElement, showError } from './dom.ts';

export function connectReportViewer(
    openUrl: (url: string) => Promise<void>,
    changeComment: (key: string, input: Record<string, unknown>) => Promise<TicketComments>,
    readReport: (key: string) => Promise<OnCallReport>,
    onChanged: () => void,
) {
    const dialog = getElement('report-dialog', HTMLDialogElement);
    const heading = getElement('report-heading', HTMLElement);
    const summary = getElement('report-summary', HTMLElement);
    const notes = getElement('report-notes', HTMLElement);
    const sources = getElement('report-sources', HTMLUListElement);
    const links = getElement('report-links', HTMLUListElement);
    const error = getElement('report-error', HTMLElement);
    const comments = connectCommentEditor(changeComment, readReport, onChanged, 'report-');
    let restoreFocus: (() => void) | undefined;
    getElement('close-report', HTMLButtonElement).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        restoreFocus?.();
        restoreFocus = undefined;
    });

    return (report: OnCallReport, returnFocus?: () => void) => {
        restoreFocus = returnFocus;
        heading.textContent = `${report.key} · ${report.title}`;
        comments.set(report.key, report);
        summary.textContent = [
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
        notes.textContent = report.body_md;
        notes.hidden = !report.body_md;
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
        showError(error);
        if (!dialog.open) dialog.showModal();
    };
}
