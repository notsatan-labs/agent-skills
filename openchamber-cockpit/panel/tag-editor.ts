import { getElement } from './dom.ts';

export function connectTagEditor() {
    const input = getElement('tag-input', HTMLInputElement);
    const add = getElement('add-tag', HTMLButtonElement);
    const entry = getElement('tag-entry', HTMLElement);
    const showEntry = getElement('show-tag-entry', HTMLButtonElement);
    const chips = getElement('tag-chips', HTMLElement);
    let labels: string[] = [];
    let compact = false;

    function render() {
        chips.replaceChildren(
            ...labels.map((label) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'tag-chip';
                chip.textContent = label;
                const remove = document.createElement('span');
                remove.className = 'tag-remove';
                remove.textContent = ' ×';
                remove.setAttribute('aria-hidden', 'true');
                chip.append(remove);
                chip.setAttribute('aria-label', `Remove tag ${label}`);
                chip.title = `Remove tag ${label}`;
                chip.addEventListener('click', () => {
                    labels = labels.filter((item) => item !== label);
                    input.setCustomValidity('');
                    render();
                    (entry.hidden ? showEntry : input).focus();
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
    function finishEntry() {
        if (!compact) return;
        entry.hidden = true;
        showEntry.textContent = '+ Tag';
        showEntry.setAttribute('aria-expanded', 'false');
        showEntry.focus();
    }

    function cancelEntry() {
        input.value = '';
        input.setCustomValidity('');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        finishEntry();
    }

    showEntry.addEventListener('click', () => {
        if (!entry.hidden) {
            cancelEntry();
            return;
        }
        entry.hidden = false;
        showEntry.textContent = 'Cancel tag';
        showEntry.setAttribute('aria-expanded', 'true');
        input.focus();
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && compact && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            cancelEntry();
        }
        if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            if (addPending()) finishEntry();
        }
    });
    add.addEventListener('click', () => {
        if (addPending() && compact) finishEntry();
        else input.focus();
    });

    return {
        set(values: string[], compactMode = false) {
            compact = compactMode;
            labels = [...values];
            input.value = '';
            input.setCustomValidity('');
            entry.hidden = compact;
            showEntry.hidden = !compact;
            showEntry.textContent = '+ Tag';
            showEntry.setAttribute('aria-expanded', 'false');
            render();
        },
        values: () => [...labels],
        hasPending: () => Boolean(input.value.trim()),
        addPending,
    };
}
