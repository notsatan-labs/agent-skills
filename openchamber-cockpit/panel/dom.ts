export function getElement<T extends HTMLElement>(id: string, elementType: new () => T): T {
    const element = document.getElementById(id);
    if (!(element instanceof elementType)) throw new Error(`Missing or invalid element: ${id}`);
    return element;
}

export function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props?: {
        className?: string;
        dataset?: Record<string, string | undefined>;
        attrs?: Record<string, string>;
    } | null,
    ...children: (Node | string | false | null | undefined)[]
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (props?.className) element.className = props.className;
    if (props?.dataset) {
        for (const [key, value] of Object.entries(props.dataset)) {
            if (value !== undefined) element.dataset[key] = value;
        }
    }
    if (props?.attrs) {
        for (const [key, value] of Object.entries(props.attrs)) {
            element.setAttribute(key, value);
        }
    }
    for (const child of children) {
        if (child !== false && child !== null && child !== undefined) element.append(child);
    }
    return element;
}

export function guardDialogBusy(dialog: HTMLDialogElement, isBusy: () => boolean) {
    dialog.addEventListener('cancel', (event) => {
        if (isBusy()) event.preventDefault();
    });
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

export function originPill(origin: string): HTMLSpanElement | null {
    if (origin !== 'agent' && origin !== 'on_call') return null;
    return origin === 'on_call'
        ? h(
              'span',
              { className: 'origin-pill oncall' },
              h('span', { className: 'origin-dot', attrs: { 'aria-hidden': 'true' } }),
              'On-Call',
          )
        : h('span', { className: 'origin-pill agent' }, 'Agent');
}

export class TicketChangedError extends Error {}
