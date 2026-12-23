import { randomUUID } from 'node:crypto';
import {
    closeSync,
    constants,
    fstatSync,
    openSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const MAX_ADDRESS_BYTES = 256;

export function reportingFile(directory: string): string {
    return join(directory, 'reporting.json');
}

export function publishReportingAddress(file: string, port: number, token: string) {
    const temporary = `${file}.${randomUUID()}`;
    try {
        writeFileSync(temporary, JSON.stringify({ port, token, pid: process.pid }), {
            mode: 0o600,
            flag: 'wx',
        });
        renameSync(temporary, file);
    } finally {
        rmSync(temporary, { force: true });
    }
}

export function readReportingAddress(file: string) {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stat = fstatSync(fd);
        if (
            !stat.isFile() ||
            stat.size > MAX_ADDRESS_BYTES ||
            (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))
        ) {
            throw new Error('Invalid reporting file.');
        }
        const data: unknown = JSON.parse(readFileSync(fd, 'utf8'));
        if (!data || typeof data !== 'object') throw new Error('Invalid reporting address.');
        const { port, token, pid } = data as Record<string, unknown>;
        if (
            typeof port !== 'number' ||
            !Number.isInteger(port) ||
            port < 1 ||
            port > 65535 ||
            typeof token !== 'string' ||
            !/^[a-f0-9]{64}$/.test(token) ||
            typeof pid !== 'number' ||
            !Number.isInteger(pid) ||
            pid < 1
        ) {
            throw new Error('Invalid reporting address.');
        }
        process.kill(pid, 0);
        return { port, token };
    } finally {
        closeSync(fd);
    }
}

export function removeReportingAddress(file: string, token: string) {
    if (readReportingAddress(file).token === token) rmSync(file, { force: true });
}
