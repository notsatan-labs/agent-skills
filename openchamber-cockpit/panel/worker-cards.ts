import type { FleetSnapshot, WorkerAutomation, WorkerCard } from '../contracts.ts';
import { errorMessage, getElement, showError } from './dom.ts';

const workerStatus = { running: 'Running', sleeping: 'Sleeping', finished: 'Finished' };

function renderAutomation(automation: WorkerAutomation, clock: Intl.DateTimeFormat) {
    const row = document.createElement('li');
    const icon = document.createElement('span');
    icon.className = 'automation-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent =
        automation.outcome === 'failed'
            ? '!'
            : automation.outcome === 'updated'
              ? '●'
              : automation.outcome === 'ok'
                ? '✓'
                : '·';
    const content = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = automation.label;
    const status = document.createElement('span');
    if (automation.outcome) status.dataset.outcome = automation.outcome;
    const result =
        automation.outcome === 'failed'
            ? 'Failed'
            : automation.outcome === 'updated'
              ? 'Updates found'
              : 'Normal';
    status.textContent =
        automation.last_run_at === null
            ? ' · Waiting for first run'
            : ` · ${result} ${clock.format(automation.last_run_at)}`;
    content.append(name, status);
    if (automation.detail) {
        const detail = document.createElement('div');
        detail.textContent = automation.detail;
        content.append(detail);
    }
    if (automation.outcome === 'failed' && automation.last_success_at !== null) {
        const lastSuccess = document.createElement('div');
        lastSuccess.textContent = `Last success ${clock.format(automation.last_success_at)}`;
        content.append(lastSuccess);
    }
    row.append(icon, content);
    return row;
}

function renderCard(
    worker: WorkerCard,
    clock: Intl.DateTimeFormat,
    openChat: (id: string) => Promise<void>,
    error: HTMLElement,
) {
    const card = document.createElement('li');
    const heading = document.createElement('header');
    const title = document.createElement('h3');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'text-control';
    open.textContent = worker.title;
    open.setAttribute('aria-label', `Open chat for ${worker.title}`);
    open.addEventListener('click', async () => {
        open.disabled = true;
        showError(error);
        try {
            await openChat(worker.worker_session_id);
        } catch (failure) {
            if (card.isConnected)
                showError(error, errorMessage(failure, 'Could not open the worker chat.'));
        } finally {
            open.disabled = false;
        }
    });
    title.append(open);
    const status = document.createElement('strong');
    status.dataset.status = worker.status;
    status.textContent = workerStatus[worker.status];
    heading.append(title, status);
    card.append(heading);
    if (worker.summary) {
        const summary = document.createElement('p');
        summary.textContent = worker.summary;
        card.append(summary);
    }
    if (worker.reported_at !== null) {
        const timestamp = document.createElement('time');
        timestamp.dateTime = new Date(worker.reported_at).toISOString();
        timestamp.textContent = `Updated ${clock.format(worker.reported_at)}`;
        card.append(timestamp);
    }
    if (worker.automations.length > 0) {
        const automations = document.createElement('ul');
        automations.className = 'worker-automations';
        automations.append(
            ...worker.automations.map((automation) => renderAutomation(automation, clock)),
        );
        card.append(automations);
    }
    return card;
}

export function connectWorkerCards(openChat: (id: string) => Promise<void>) {
    const section = getElement('on-call-workers', HTMLElement);
    const count = getElement('worker-count', HTMLElement);
    const list = getElement('worker-cards', HTMLUListElement);
    const empty = getElement('worker-empty', HTMLElement);
    const error = getElement('worker-error', HTMLElement);
    let snapshot: FleetSnapshot | undefined;

    return {
        hasWorkers: () => Boolean(snapshot?.workers.length),
        setSnapshot(next?: FleetSnapshot) {
            section.hidden = false;
            showError(
                error,
                next ? undefined : 'Could not read worker cards. Refresh to try again.',
            );
            const previous = snapshot;
            if (next) snapshot = next;
            if (
                !next ||
                (previous?.shift_id === next.shift_id && previous.revision === next.revision)
            )
                return;
            const clock = new Intl.DateTimeFormat(undefined, {
                timeZone: next.timezone ?? undefined,
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
                timeZoneName: 'short',
            });
            list.replaceChildren(
                ...next.workers.map((worker) => renderCard(worker, clock, openChat, error)),
            );
            list.hidden = next.workers.length === 0;
            empty.hidden = !list.hidden;
        },
        renderShift(activeStart: number | undefined) {
            if (!snapshot) return;
            const { starts_at: start, timezone, workers } = snapshot;
            const offShift =
                start === null
                    ? activeStart === undefined
                    : snapshot.off_shift || start !== activeStart;
            if (
                section.dataset.offShift === String(offShift) &&
                count.dataset.revision === String(snapshot.revision)
            )
                return;
            section.dataset.offShift = String(offShift);
            count.dataset.revision = String(snapshot.revision);
            const shiftDate =
                offShift && start !== null
                    ? new Intl.DateTimeFormat(undefined, {
                          timeZone: timezone ?? undefined,
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                      }).format(start)
                    : null;
            count.textContent = [
                offShift ? 'Off shift' : 'Current shift',
                shiftDate,
                `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}`,
            ]
                .filter(Boolean)
                .join(' · ');
        },
    };
}
