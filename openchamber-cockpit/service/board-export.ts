import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Sprint, TaskLane, TaskTicket } from '../contracts.ts';
import { TaskBoardError } from './task-board-error.ts';

export interface BoardExport {
    lanes: TaskLane[];
    sprints: Sprint[];
    tickets: TaskTicket[];
}

function publishedTicket(ticket: TaskTicket) {
    const { comments, approval_needed: _approval, ...fields } = ticket;
    return {
        ...fields,
        comments: comments
            .filter(({ body_md }) => body_md !== null)
            .map(({ pending_body_md: _draft, pending_token: _token, ...comment }) => comment),
    };
}

function oneLine(text: string) {
    return text.replace(/\s+/g, ' ').trim();
}

function markdown(data: BoardExport, title: string): string {
    const lanes = new Map(data.lanes.map(({ id, name }) => [id, name]));
    const lines = [`# ${title}`, ''];
    for (const ticket of data.tickets.map(publishedTicket)) {
        lines.push(
            `## ${ticket.key} · ${oneLine(ticket.title)}`,
            '',
            `- Lane: ${oneLine(lanes.get(ticket.lane_id) ?? ticket.lane_id)}`,
            `- Status: ${ticket.resolved ? 'Resolved' : 'Open'}${ticket.archived ? ' · Archived' : ''}`,
        );
        if (ticket.tags.length)
            lines.push(`- Tags: ${ticket.tags.map(({ name }) => oneLine(name)).join(', ')}`);
        if (ticket.sprints.length)
            lines.push(`- Sprints: ${ticket.sprints.map(({ name }) => oneLine(name)).join(', ')}`);
        if (ticket.body_md) lines.push('', ticket.body_md);
        if (ticket.sources.length) {
            lines.push('', '### Linked work', '');
            for (const source of ticket.sources) {
                lines.push(`- ${source.title ? `${oneLine(source.title)}: ` : ''}<${source.url}>`);
            }
        }
        if (ticket.comments.length) {
            lines.push('', '### Comments', '');
            for (const comment of ticket.comments) {
                lines.push(
                    `**${comment.author === 'human' ? 'You' : 'Agent'}**`,
                    '',
                    comment.body_md ?? '',
                    '',
                );
            }
        }
        lines.push('');
    }
    if (data.tickets.length === 0) lines.push('No tickets.', '');
    return lines.join('\n');
}

export async function saveBoardExport(
    directory: string,
    input: Record<string, unknown>,
    read: (key?: string) => BoardExport,
) {
    const { format, key } = input;
    if (format !== 'json' && format !== 'markdown') {
        throw new TaskBoardError('Choose JSON or Markdown.');
    }
    if (key !== undefined && typeof key !== 'string') {
        throw new TaskBoardError('Enter a ticket key such as CPK:42.');
    }
    const data = read(key);
    const created = new Date().toISOString();
    const slug = key === undefined ? 'task-board' : data.tickets[0].key.replace(':', '-');
    const content =
        format === 'json'
            ? `${JSON.stringify(
                  {
                      version: 1,
                      scope: key === undefined ? 'task' : 'ticket',
                      exported_at: created,
                      ...data,
                      tickets: data.tickets.map(publishedTicket),
                  },
                  null,
                  2,
              )}\n`
            : markdown(data, key === undefined ? 'Task board' : 'Ticket export');

    const exports = join(directory, 'exports');
    await mkdir(exports, { recursive: true, mode: 0o700 });
    if (!(await lstat(exports)).isDirectory())
        throw new Error('The export folder must be a directory.');
    const extension = format === 'json' ? 'json' : 'md';
    const path = join(exports, `${slug}-${created.slice(0, 10)}-${randomUUID()}.${extension}`);
    const temporary = `${path}.partial`;
    const file = await open(temporary, 'wx', 0o600);
    try {
        await file.writeFile(content, 'utf8');
        await file.close();
        await rename(temporary, path);
    } catch (error) {
        await file.close().catch(() => {});
        await unlink(temporary).catch(() => {});
        throw error;
    }
    return { path };
}
