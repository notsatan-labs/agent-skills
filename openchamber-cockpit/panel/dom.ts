export function getElement<T extends HTMLElement>(id: string, elementType: new () => T): T {
    const element = document.getElementById(id);
    if (!(element instanceof elementType)) throw new Error(`Missing or invalid element: ${id}`);
    return element;
}

export function showError(element: HTMLElement, message = '') {
    element.textContent = message;
    element.hidden = !message;
}

export function errorMessage(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : fallback;
}

export function populateSelect(
    select: HTMLSelectElement,
    entries: Iterable<readonly [string, string]>,
) {
    for (const [value, label] of entries) select.add(new Option(label, value));
}

export function positionCoverageDialog(
    dialog: HTMLDialogElement,
    anchor: HTMLElement,
    gap: number,
) {
    const { bottom, right } = anchor.getBoundingClientRect();
    dialog.style.setProperty('--coverage-top', `${bottom + gap}px`);
    dialog.style.setProperty('--coverage-right', `${window.innerWidth - right}px`);
}

export function reportFieldError(
    details: HTMLDetailsElement,
    input: HTMLInputElement,
    message: string,
) {
    details.open = true;
    input.setCustomValidity(message);
    return input.reportValidity();
}

export class TicketChangedError extends Error {}
