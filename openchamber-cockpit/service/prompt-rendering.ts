import {
    chmodSync,
    closeSync,
    constants,
    fstatSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { TaskBoardError } from './task-board-error.ts';

const maxFileBytes = 64 * 1024;
const templateName = /^(?:architecture|prompt-[a-z0-9-]{1,80})\.md$/;
const workerBase = 'prompt-worker.md';
const keyName = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const placeholder = /\{\{([A-Za-z_][A-Za-z0-9_.-]*)\}\}/g;

function entries(directory: string) {
    const info = lstatSync(directory, { throwIfNoEntry: false });
    if (!info) return [];
    if (!info.isDirectory()) throw new TaskBoardError('Use a local On-Call prompt directory.', 503);
    return readdirSync(directory, { withFileTypes: true });
}

function readInput(directory: string, name: string) {
    try {
        const path = join(directory, name);
        if (lstatSync(path).isSymbolicLink()) throw new Error();
        const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            const info = fstatSync(fd);
            if (!info.isFile() || info.size > maxFileBytes) throw new Error();
            const content = readFileSync(fd);
            if (content.length > maxFileBytes) throw new Error();
            return content.toString('utf8');
        } finally {
            closeSync(fd);
        }
    } catch {
        throw new TaskBoardError(`Could not read ${name} as a local file of at most 64 KiB.`, 503);
    }
}

function promptValues(directory: string, hasSettings: boolean) {
    if (!hasSettings) return new Map<string, unknown>();
    const source = readInput(directory, 'secrets.yaml');
    try {
        const document = parseDocument(source, {
            prettyErrors: false,
            uniqueKeys: true,
            merge: false,
            intAsBigInt: true,
        });
        if (document.errors.length || document.warnings.length) throw new Error();
        if (document.contents === null) return new Map<string, unknown>();
        const values: unknown = document.toJS({ maxAliasCount: 0, mapAsMap: true });
        if (!(values instanceof Map)) throw new Error();
        for (const [key, value] of values) {
            if (
                typeof key !== 'string' ||
                !keyName.test(key) ||
                (typeof value !== 'string' &&
                    typeof value !== 'boolean' &&
                    typeof value !== 'bigint' &&
                    !(typeof value === 'number' && Number.isFinite(value)))
            )
                throw new Error();
        }
        return values as Map<string, unknown>;
    } catch {
        throw new TaskBoardError(
            'Use flat YAML with named keys and scalar values in prompts/secrets.yaml.',
            503,
        );
    }
}

function removeOldFiles(directory: string, keep: ReadonlySet<string>) {
    for (const file of entries(directory)) {
        if (templateName.test(file.name) && !file.isDirectory() && !keep.has(file.name))
            rmSync(join(directory, file.name), { force: true });
    }
}

export function renderPrompts(directory: string) {
    const source = join(directory, 'prompts');
    const output = join(directory, 'rendered-prompts');
    let staging: string | undefined;
    try {
        const inputs = entries(source);
        const names = inputs
            .map(({ name }) => name)
            .filter((name) => name !== workerBase && templateName.test(name))
            .sort();
        if (!names.length) {
            removeOldFiles(output, new Set());
            return null;
        }

        const values = promptValues(
            source,
            inputs.some(({ name }) => name === 'secrets.yaml'),
        );
        const templates = new Map(names.map((name) => [name, readInput(source, name).trim()]));
        const base = names.some((name) => name.startsWith('prompt-worker-'))
            ? readInput(source, workerBase).trim()
            : '';
        const rendered = new Map<string, string>();
        for (const [name, template] of templates) {
            if (!template) throw new TaskBoardError(`Prompt ${name} is empty.`, 503);
            const worker = name.startsWith('prompt-worker-');
            if (worker && !base) throw new TaskBoardError(`Add ${workerBase} for ${name}.`, 503);
            const text = worker ? `${base}\n\n${template}` : template;
            let bytes = Buffer.byteLength(text);
            const final = text.replaceAll(placeholder, (match, key: string) => {
                if (!values.has(key))
                    throw new TaskBoardError(`Missing prompt key ${key} for ${name}.`, 503);
                const value = String(values.get(key));
                bytes += Buffer.byteLength(value) - match.length;
                if (bytes > 2 * maxFileBytes)
                    throw new TaskBoardError(`Rendered prompt ${name} is too large.`, 503);
                return value;
            });
            rendered.set(name, `${final}\n`);
        }

        mkdirSync(output, { recursive: true, mode: 0o700 });
        entries(output);
        if (process.platform !== 'win32') chmodSync(output, 0o700);
        staging = mkdtempSync(join(directory, '.rendered-prompts-'));
        for (const [name, text] of rendered)
            writeFileSync(join(staging, name), text, { mode: 0o600, flag: 'wx' });
        for (const name of rendered.keys()) renameSync(join(staging, name), join(output, name));
        removeOldFiles(output, new Set(rendered.keys()));
        return { prompts_dir: output, files: [...rendered.keys()] };
    } catch (error) {
        try {
            removeOldFiles(output, new Set());
        } catch {
            throw new TaskBoardError('Could not clear outdated On-Call prompt files.', 503);
        }
        if (error instanceof TaskBoardError) throw error;
        throw new TaskBoardError('Could not prepare the On-Call prompt files.', 503);
    } finally {
        if (staging) rmSync(staging, { recursive: true, force: true });
    }
}

export function refreshPrompts(directory: string) {
    try {
        renderPrompts(directory);
    } catch (error) {
        console.warn(
            error instanceof TaskBoardError ? error.message : 'Could not prepare On-Call prompts.',
        );
    }
}
