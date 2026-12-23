import { getElement } from './dom.ts';

export function connectTagEditor() {
    const input = getElement('tag-input', HTMLInputElement);
    const add = getElement('add-tag', HTMLButtonElement);
    const chips = getElement('tag-chips', HTMLElement);
    let labels: string[] = [];

    function render() {
        chips.replaceChildren(
            ...labels.map((label) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'tag-chip';
                chip.textContent = `${label} ×`;
                chip.setAttribute('aria-label', `Remove tag ${label}`);
                chip.addEventListener('click', () => {
                    labels = labels.filter((item) => item !== label);
                    input.setCustomValidity('');
                    render();
                    input.focus();
                });
                return chip;
            }),
        );
    }

    function addPending(): boolean {
        const label = input.value.trim().normalize('NFC');
        if (!label) return true;
        if (labels.some((name) => name.toLowerCase() === label.toLowerCase())) {
            input.value = '';
            return true;
        }
        if (labels.length === 12) {
            input.setCustomValidity('Use at most 12 tags per ticket.');
            return input.reportValidity();
        }
        labels.push(label);
        input.value = '';
        render();
        return true;
    }

    input.addEventListener('input', () => input.setCustomValidity(''));
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            addPending();
        }
    });
    add.addEventListener('click', () => {
        addPending();
        input.focus();
    });

    return {
        set(values: string[]) {
            labels = [...values];
            input.value = '';
            input.setCustomValidity('');
            render();
        },
        values: () => [...labels],
        hasPending: () => Boolean(input.value.trim()),
        addPending,
    };
}
