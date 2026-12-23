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
export class TicketChangedError extends Error {}
