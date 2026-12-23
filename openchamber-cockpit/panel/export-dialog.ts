import { errorMessage, getElement, showError } from './dom.ts';

export function connectExportDialog(
    saveExport: (format: string, key?: string) => Promise<{ path: string }>,
    copy: (path: string) => Promise<void>,
) {
    const dialog = getElement('export-dialog', HTMLDialogElement);
    const title = getElement('export-heading', HTMLElement);
    const format = getElement('export-format', HTMLSelectElement);
    const save = getElement('save-export', HTMLButtonElement);
    const close = getElement('close-export', HTMLButtonElement);
    const copyPath = getElement('copy-export-path', HTMLButtonElement);
    const result = getElement('export-result', HTMLElement);
    const file = getElement('export-path', HTMLElement);
    const error = getElement('export-error', HTMLElement);
    let key: string | undefined;

    save.addEventListener('click', async () => {
        if (save.disabled) return;
        save.disabled = true;
        close.disabled = true;
        showError(error);
        try {
            const { path } = await saveExport(format.value, key);
            file.textContent = path;
            result.hidden = false;
            copyPath.focus();
        } catch (failure) {
            showError(error, errorMessage(failure, 'Could not save the export.'));
            save.disabled = false;
        } finally {
            close.disabled = false;
        }
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
        if (close.disabled) event.preventDefault();
    });
    copyPath.addEventListener('click', async () => {
        const path = file.textContent;
        if (!path) return;
        try {
            await copy(path);
            if (dialog.open && file.textContent === path) copyPath.textContent = 'Copied';
        } catch (failure) {
            if (dialog.open && file.textContent === path) {
                showError(error, errorMessage(failure, 'Could not copy the path.'));
            }
        }
    });
    return (ticket?: string) => {
        if (dialog.open) return;
        key = ticket;
        title.textContent = ticket ? `Export ${ticket}` : 'Export Task board';
        format.value = 'json';
        file.textContent = '';
        copyPath.textContent = 'Copy path';
        result.hidden = true;
        save.disabled = false;
        showError(error);
        dialog.showModal();
    };
}
