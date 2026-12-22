import type { Sprint, SprintDraft } from '../contracts.ts';
import { errorMessage, getElement, showError } from './dom.ts';

function today() {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, '0'))
        .join('-');
}

function twoWeekEnd(start: string) {
    const date = new Date(`${start}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 13);
    return date.toISOString().slice(0, 10);
}

export function connectSprintForm(
    save: (sprint: Sprint | undefined, draft: SprintDraft) => Promise<void>,
) {
    const dialog = getElement('sprint-dialog', HTMLDialogElement);
    const form = getElement('sprint-form', HTMLFormElement);
    const heading = getElement('sprint-heading', HTMLElement);
    const name = getElement('sprint-name', HTMLInputElement);
    const start = getElement('sprint-start', HTMLInputElement);
    const end = getElement('sprint-end', HTMLInputElement);
    const timezone = getElement('sprint-timezone', HTMLInputElement);
    const timezoneOptions = getElement('sprint-timezones', HTMLDataListElement);
    const error = getElement('sprint-error', HTMLElement);
    const cancel = getElement('cancel-sprint', HTMLButtonElement);
    const submit = getElement('save-sprint', HTMLButtonElement);
    let editing: Sprint | undefined;
    let defaultEnd = '';
    timezoneOptions.replaceChildren(
        ...['UTC', ...Intl.supportedValuesOf('timeZone')].map((zone) => new Option(zone, zone)),
    );

    start.addEventListener('change', () => {
        end.min = start.value;
        if (
            start.value &&
            start.validity.valid &&
            (end.value === defaultEnd || end.value < start.value)
        ) {
            defaultEnd = twoWeekEnd(start.value);
            end.value = defaultEnd;
        }
    });

    async function submitSprint() {
        if (submit.disabled || !form.reportValidity()) return;
        submit.disabled = true;
        cancel.disabled = true;
        showError(error);
        try {
            await save(editing, {
                name: name.value,
                starts_on: start.value,
                ends_on: end.value,
                timezone: timezone.value,
            });
            dialog.close();
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not save the sprint.'));
        } finally {
            submit.disabled = false;
            cancel.disabled = false;
        }
    }

    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
        if (cancel.disabled) event.preventDefault();
    });
    submit.addEventListener('click', () => void submitSprint());
    form.addEventListener('keydown', (event) => {
        if (
            event.key === 'Enter' &&
            !event.isComposing &&
            (event.target === name || event.target === timezone)
        ) {
            event.preventDefault();
            void submitSprint();
        }
    });
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        void submitSprint();
    });

    return function openSprintForm(sprint: Sprint | undefined, sequence: number) {
        editing = sprint;
        name.value = sprint?.name ?? `Sprint ${sequence}`;
        start.value = sprint?.starts_on ?? today();
        defaultEnd = sprint ? '' : twoWeekEnd(start.value);
        end.value = sprint?.ends_on ?? defaultEnd;
        end.min = start.value;
        timezone.value = sprint?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
        heading.textContent = sprint ? 'Edit sprint' : 'Set sprint';
        submit.textContent = sprint ? 'Save changes' : 'Set sprint';
        showError(error);
        dialog.showModal();
        name.focus();
    };
}
