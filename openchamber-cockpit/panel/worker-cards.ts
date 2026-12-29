import type { FleetSnapshot, WorkerAutomation, WorkerCard } from '../contracts.ts';
import { errorMessage, getElement, h, showError } from './dom.ts';

const workerStatus = { running: 'Running', sleeping: 'Sleeping', finished: 'Finished' };

function renderAutomation(automation: WorkerAutomation, clock: Intl.DateTimeFormat) {
    const icon =
        automation.outcome === 'failed'
            ? '!'
            : automation.outcome === 'updated'
              ? '●'
              : automation.outcome === 'ok'
                ? '✓'
                : '·';
    const result =
        automation.outcome === 'failed'
            ? 'Failed'
            : automation.outcome === 'updated'
              ? 'Updates found'
              : 'Normal';
    const statusText =
        automation.last_run_at === null
            ? ' · Waiting for first run'
            : ` · ${result} ${clock.format(automation.last_run_at)}`;
    return h(
        'li',
        null,
        h('span', { className: 'automation-icon', attrs: { 'aria-hidden': 'true' } }, icon),
        h(
            'div',
            null,
            h('strong', null, automation.label),
            h('span', { dataset: { outcome: automation.outcome ?? undefined } }, statusText),
            automation.detail ? h('div', null, automation.detail) : null,
            automation.outcome === 'failed' && automation.last_success_at !== null
                ? h('div', null, `Last success ${clock.format(automation.last_success_at)}`)
                : null,
        ),
    );
}

function renderCard(
    worker: WorkerCard,
    clock: Intl.DateTimeFormat,
    openChat: (id: string) => Promise<void>,
    error: HTMLElement,
) {
    const open = h(
        'button',
        {
            className: 'text-control',
            attrs: { type: 'button', 'aria-label': `Open chat for ${worker.title}` },
        },
        worker.title,
    );
    const card = h(
        'li',
        null,
        h(
            'header',
            null,
            h('h3', null, open),
            h('strong', { dataset: { status: worker.status } }, workerStatus[worker.status]),
        ),
        worker.summary ? h('p', null, worker.summary) : null,
        worker.reported_at !== null
            ? h(
                  'time',
                  { attrs: { datetime: new Date(worker.reported_at).toISOString() } },
                  `Updated ${clock.format(worker.reported_at)}`,
              )
            : null,
        worker.automations.length > 0
            ? h(
                  'ul',
                  { className: 'worker-automations' },
                  ...worker.automations.map((automation) => renderAutomation(automation, clock)),
              )
            : null,
    );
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
