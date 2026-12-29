import {
    type CoverageDisplay,
    type CoverageDisplayWindow,
    type FleetSnapshot,
    type OnCallCard,
    type OnCallReport,
    type OnCallSnapshot,
    PRIORITY_LABELS,
    type ReportBucket,
} from '../contracts.ts';
import { activeCoverageShift, coverageClock, coverageHours } from './coverage-clock.ts';
import { errorMessage, getElement, originPill, showError } from './dom.ts';
import { connectWorkerCards } from './worker-cards.ts';

const BUCKETS = ['attention', 'backlog'] as const;
const PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const REPORT_ROW = 'button[data-report-key]';

interface ReportPage {
    list: HTMLUListElement;
    count: HTMLElement;
    end: HTMLElement;
    loaded: number;
    cursor: string | null;
    loading: boolean;
}

export function connectOnCallView(
    getCoverage: () => Promise<CoverageDisplay>,
    getFleet: () => Promise<FleetSnapshot>,
    getReports: (bucket: ReportBucket, limit: number, cursor?: string) => Promise<OnCallSnapshot>,
    readReport: (key: string) => Promise<OnCallReport>,
    showReport: (report: OnCallReport, returnFocus: () => void) => void,
    openChat: (id: string) => Promise<void>,
    updateCoverageControls: (coverage: CoverageDisplayWindow | null) => Promise<void>,
) {
    const nav = getElement('coverage-nav', HTMLElement);
    const tabs = getElement('coverage-tabs', HTMLElement);
    const onCallTab = getElement('on-call-tab', HTMLButtonElement);
    const taskTab = getElement('task-tab', HTMLButtonElement);
    const taskHeading = getElement('task-heading', HTMLElement);
    const refresh = getElement('refresh-on-call', HTMLButtonElement);
    const onCall = getElement('on-call-view', HTMLElement);
    const tasks = getElement('task-view', HTMLElement);
    const summary = getElement('coverage-summary', HTMLElement);
    const error = getElement('on-call-error', HTMLElement);
    const ring = getElement('coverage-ring', HTMLElement);
    const elapsed = document.getElementById('coverage-elapsed');
    const clockLabel = getElement('coverage-clock-label', HTMLElement);
    const clockValue = getElement('coverage-clock-value', HTMLElement);
    const reports = getElement('on-call-reports', HTMLElement);
    const workers = connectWorkerCards(openChat);
    let coverage: CoverageDisplayWindow | null = null;
    let coverageReadyForMotion = false;
    let clockUpdate: number | undefined;
    let coverageRequest = 0;
    let reportRequest = 0;
    let detailRequest = 0;
    let revision: number | undefined;
    let dateTime = new Intl.DateTimeFormat();
    const pages = Object.fromEntries(
        BUCKETS.map((bucket) => [
            bucket,
            {
                list: getElement(`${bucket}-reports`, HTMLUListElement),
                count: getElement(`${bucket}-count`, HTMLElement),
                end: getElement(`${bucket}-page-end`, HTMLElement),
                loaded: 0,
                cursor: null,
                loading: false,
            },
        ]),
    ) as Record<ReportBucket, ReportPage>;

    function showView(showOnCall: boolean) {
        ++detailRequest;
        onCall.hidden = !showOnCall;
        tasks.hidden = showOnCall;
        onCallTab.tabIndex = showOnCall ? 0 : -1;
        taskTab.tabIndex = showOnCall ? -1 : 0;
        onCallTab.setAttribute('aria-selected', String(showOnCall));
        taskTab.setAttribute('aria-selected', String(!showOnCall));
        renderClock();
    }

    function selectView(showOnCall: boolean) {
        const enteringOnCall = showOnCall && onCall.hidden;
        if (enteringOnCall) coverageReadyForMotion = false;
        showView(showOnCall);
        if (enteringOnCall) void refreshCoverage();
        else if (showOnCall) void refreshReports();
    }

    function renderClock() {
        window.clearTimeout(clockUpdate);
        if (onCall.hidden || document.hidden) {
            ring.classList.remove('coverage-ring-active');
            return;
        }
        const now = Date.now();
        const active = coverage && activeCoverageShift(coverage, now);
        workers.renderShift(active?.starts_at);
        ring.classList.toggle('coverage-ring-active', Boolean(active) && coverageReadyForMotion);
        const clock = coverage
            ? coverageClock(coverage, now)
            : { elapsed: 0, label: '', value: 'Off shift' };
        elapsed?.setAttribute('stroke-dasharray', `${clock.elapsed} 1`);
        elapsed?.setAttribute('opacity', clock.elapsed > 0 ? '1' : '0');
        clockLabel.hidden = !clock.label;
        clockLabel.textContent = clock.label;
        clockLabel.dataset.mode = clock.value === 'On-Call' ? 'continuous' : '';
        clockValue.textContent = clock.value;
        const label = clock.label || (clock.value === 'Off shift' ? '' : 'Time left in shift:');
        ring.setAttribute('aria-label', `${label} ${clock.value}`.trim());
        const untilCutoff = active ? active.ends_at - now : Infinity;
        clockUpdate = window.setTimeout(renderClock, Math.min(15_000, untilCutoff));
    }

    function reportRow(ticket: OnCallCard) {
        const row = document.createElement('li');
        if (ticket.origin === 'agent' || ticket.origin === 'on_call')
            row.dataset.origin = ticket.origin;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.reportKey = ticket.key;
        const key = document.createElement('span');
        key.className = 'ticket-key';
        key.textContent = ticket.key;
        const title = document.createElement('strong');
        title.textContent = ticket.title;
        const chevron = document.createElement('span');
        chevron.className = 'ticket-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.textContent = '›';
        const details = document.createElement('span');
        details.className = 'report-row-details';
        const pill = originPill(ticket.origin);
        if (pill) details.append(pill, ' ');
        details.append(
            [
                ticket.report_status === 'fyi' ? 'FYI' : 'Action required',
                dateTime.format(ticket.activity_at),
                ticket.resolved ? 'Resolved' : '',
            ]
                .filter(Boolean)
                .join(' · '),
        );
        button.append(key, title, chevron, details);
        if (ticket.approval_needed) {
            const approval = document.createElement('span');
            approval.className = 'ticket-approval';
            approval.textContent = ' · Approval needed';
            details.append(approval);
        }
        if (ticket.priority_rank !== null) {
            const chips = document.createElement('span');
            chips.className = 'report-row-details';
            const chip = document.createElement('span');
            chip.className = 'ticket-chip';
            chip.textContent = `${PRIORITY_LABELS[ticket.priority_rank]} priority`;
            chips.append(chip);
            button.append(chips);
        }
        button.addEventListener('click', async () => {
            const requested = ++detailRequest;
            try {
                const report = await readReport(ticket.key);
                if (requested === detailRequest && !onCall.hidden) {
                    showReport(report, () => {
                        const target = onCall.hidden
                            ? taskHeading
                            : (reportButton(ticket.key) ?? reports);
                        target.focus({ preventScroll: true });
                    });
                }
            } catch (failure) {
                if (requested === detailRequest)
                    showError(error, errorMessage(failure, 'Could not open the On-Call report.'));
            }
        });
        row.append(button);
        return row;
    }

    function renderReports(snapshot: OnCallSnapshot, append: boolean) {
        const page = pages[snapshot.bucket];
        const rows = snapshot.tickets.map(reportRow);
        if (append) page.list.append(...rows);
        else page.list.replaceChildren(...rows);
        if (snapshot.total === 0) {
            const empty = document.createElement('li');
            empty.className = 'on-call-empty';
            empty.textContent = 'No tickets';
            page.list.append(empty);
        }
        page.loaded = append ? page.loaded + rows.length : rows.length;
        page.count.textContent = `${snapshot.total} ${snapshot.total === 1 ? 'ticket' : 'tickets'}`;
        page.cursor = snapshot.next_cursor;
        page.end.hidden = !page.cursor;
        observer.unobserve(page.end);
        if (page.cursor) observer.observe(page.end);
    }

    function reportButton(key: string | undefined) {
        return key
            ? reports.querySelector<HTMLButtonElement>(`[data-report-key="${CSS.escape(key)}"]`)
            : null;
    }

    async function readLoadedReports(bucket: ReportBucket) {
        const limit = Math.max(pages[bucket].loaded, PAGE_SIZE);
        const first = await getReports(bucket, Math.min(limit, MAX_PAGE_SIZE));
        if (first.revision === revision) return first;
        while (first.next_cursor && first.tickets.length < limit) {
            const more = await getReports(
                bucket,
                Math.min(limit - first.tickets.length, MAX_PAGE_SIZE),
                first.next_cursor,
            );
            if (more.revision !== first.revision)
                throw new Error('Reports changed during refresh. Try again.');
            first.tickets.push(...more.tickets);
            first.next_cursor = more.next_cursor;
        }
        return first;
    }

    async function refreshReports() {
        if (onCall.hidden) return;
        const requested = ++reportRequest;
        refresh.disabled = true;
        showError(error);
        try {
            const load = () => Promise.all(BUCKETS.map(readLoadedReports));
            let snapshots = await load();
            if (snapshots[0].revision !== snapshots[1].revision) snapshots = await load();
            if (requested !== reportRequest || onCall.hidden) return;
            if (snapshots[0].revision !== snapshots[1].revision)
                throw new Error('Reports changed during refresh. Try again.');
            if (snapshots[0].revision === revision) return;
            revision = snapshots[0].revision;
            const top = reports.scrollTop;
            const scrollBounds = reports.getBoundingClientRect();
            const anchor = Array.from(reports.querySelectorAll<HTMLButtonElement>(REPORT_ROW)).find(
                (button) => button.getBoundingClientRect().bottom > scrollBounds.top,
            );
            const anchorTop = anchor?.getBoundingClientRect().top;
            const selected =
                document.activeElement instanceof HTMLElement
                    ? document.activeElement.dataset.reportKey
                    : undefined;
            for (const snapshot of snapshots) renderReports(snapshot, false);
            const replacement = reportButton(anchor?.dataset.reportKey);
            if (replacement && anchorTop !== undefined)
                reports.scrollTop += replacement.getBoundingClientRect().top - anchorTop;
            else reports.scrollTop = top;
            if (selected) {
                (reportButton(selected) ?? reports).focus({ preventScroll: true });
            }
        } catch (failure) {
            if (requested === reportRequest)
                showError(error, errorMessage(failure, 'Could not read On-Call reports.'));
        } finally {
            if (requested === reportRequest) refresh.disabled = false;
        }
    }

    async function loadMore(bucket: ReportBucket) {
        const page = pages[bucket];
        const cursor = page.cursor;
        if (!cursor || page.loading || onCall.hidden) return;
        page.loading = true;
        try {
            const snapshot = await getReports(bucket, PAGE_SIZE, cursor);
            if (page.cursor !== cursor || onCall.hidden) return;
            if (revision !== snapshot.revision) await refreshReports();
            else renderReports(snapshot, true);
        } catch (failure) {
            if (page.cursor === cursor && !onCall.hidden) {
                await refreshReports();
                if (page.cursor === cursor)
                    showError(error, errorMessage(failure, 'Could not load more reports.'));
            }
        } finally {
            page.loading = false;
            if (page.cursor !== cursor && page.cursor && !onCall.hidden) {
                observer.unobserve(page.end);
                observer.observe(page.end);
            }
        }
    }

    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const bucket = BUCKETS.find((key) => pages[key].end === entry.target);
                if (bucket) void loadMore(bucket);
            }
        },
        { root: reports },
    );

    async function refreshCoverage(activate = false) {
        const requested = ++coverageRequest;
        try {
            const [result, cards] = await Promise.all([
                getCoverage(),
                getFleet().catch(() => undefined),
            ]);
            if (requested !== coverageRequest) return;
            workers.setSnapshot(cards);
            const autoSelect = requested === 1 && document.activeElement === document.body;
            const next = result.window;
            const showOnCall = Boolean(next) || workers.hasWorkers();
            if (next?.timezone !== coverage?.timezone && next) {
                dateTime = new Intl.DateTimeFormat(undefined, {
                    timeZone: next.timezone,
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hourCycle: 'h23',
                });
                revision = undefined;
            }
            coverage = next;
            coverageReadyForMotion = !document.hidden;
            const focused = document.activeElement;
            const returnFocus = !showOnCall && (nav.contains(focused) || onCall.contains(focused));
            nav.hidden = !showOnCall;
            tasks.setAttribute('role', showOnCall ? 'tabpanel' : 'region');
            const controls = updateCoverageControls(next);
            if (!showOnCall) {
                showView(false);
                if (returnFocus) taskHeading.focus();
                await controls;
                return;
            }
            summary.textContent = coverage
                ? `${dateTime.format(coverage.starts_at)} → ${dateTime.format(coverage.ends_at)} · ${coverageHours(coverage)} · time zone: ${coverage.timezone}`
                : 'No upcoming coverage';
            if (autoSelect || activate) {
                showView(true);
                void refreshReports();
                if (activate) onCallTab.focus();
            } else if (!onCall.hidden) {
                renderClock();
                await refreshReports();
            }
            await controls;
        } catch (failure) {
            if (requested !== coverageRequest || onCall.hidden) return;
            await refreshReports();
            if (requested === coverageRequest && !onCall.hidden)
                showError(error, errorMessage(failure, 'Could not read the saved coverage.'));
        }
    }

    onCallTab.addEventListener('click', () => selectView(true));
    taskTab.addEventListener('click', () => selectView(false));
    tabs.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const selectOnCall = event.key === 'Home' || (event.key !== 'End' && onCall.hidden);
        selectView(selectOnCall);
        (selectOnCall ? onCallTab : taskTab).focus();
    });
    document.addEventListener('visibilitychange', () => {
        coverageReadyForMotion = false;
        renderClock();
    });

    return { refreshCoverage, refreshReports };
}
