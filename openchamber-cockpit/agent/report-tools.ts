import { parseTicketId } from '../ticket-key.ts';
import { fleetTools } from './fleet-tools.ts';
import { type ReportingTool, reportRequest } from './reporting-client.ts';

export const TICKET_KEY_INPUT = { type: 'string', description: 'Ticket key, such as CPK:42.' };

export function requireCpk(value: unknown) {
    const id = parseTicketId(value);
    if (id === null) throw new Error('Enter a ticket key such as CPK:42.');
    return `CPK:${id}`;
}

const TITLE = { type: 'string', minLength: 1, maxLength: 200 };
const NOTES = { type: 'string', maxLength: 8000 };
const STATUS = { type: 'string', enum: ['fyi', 'action_required'] };
const SOURCES = {
    type: 'array',
    maxItems: 12,
    items: {
        type: 'object',
        properties: {
            kind: { type: 'string', enum: ['jira', 'pr', 'confluence'] },
            url: { type: 'string' },
            title: { type: ['string', 'null'] },
            context: { type: ['string', 'null'] },
        },
        required: ['kind', 'url'],
        additionalProperties: false,
    },
};

export function reportTools(endpoint: string): ReportingTool[] {
    return [
        ...fleetTools(endpoint),
        {
            name: 'cpk_register_lead',
            description: 'Register this scheduled chat as the Lead for its coverage shift.',
            input: {
                type: 'object',
                properties: { shift_id: { type: 'integer', minimum: 1 } },
                required: ['shift_id'],
                additionalProperties: false,
            },
            options: { codemode: false },
            async execute(input, context) {
                const lead = await reportRequest(
                    endpoint,
                    context,
                    'POST',
                    '/agent/coverage/register-lead',
                    { shift_id: input.shift_id },
                );
                return { content: JSON.stringify(lead) };
            },
        },
        {
            name: 'cpk_render_prompts',
            description:
                'Rebuild the local prompt files and return their directory for your active shift.',
            input: {
                type: 'object',
                properties: { shift_id: { type: 'integer', minimum: 1 } },
                required: ['shift_id'],
                additionalProperties: false,
            },
            options: { codemode: false },
            async execute({ shift_id }, context) {
                const prepared = await reportRequest(
                    endpoint,
                    context,
                    'POST',
                    '/agent/coverage/render-prompts',
                    { shift_id },
                );
                return { content: JSON.stringify(prepared) };
            },
        },
        {
            name: 'cpk_create_ticket',
            description: 'Create an On-Call report in Reports Backlog and return its CPK.',
            input: {
                type: 'object',
                properties: {
                    title: TITLE,
                    body_md: NOTES,
                    report_status: STATUS,
                    sources: SOURCES,
                    observation: {
                        type: 'object',
                        properties: {
                            observed_at: {
                                type: 'integer',
                                description: 'UTC milliseconds since the Unix epoch.',
                            },
                            trigger_id: { type: 'string' },
                            finding_key: { type: 'string' },
                        },
                        required: ['observed_at'],
                        additionalProperties: false,
                    },
                },
                required: ['title', 'body_md', 'report_status'],
                additionalProperties: false,
            },
            options: { codemode: false },
            async execute(input, context) {
                const ticket = await reportRequest(
                    endpoint,
                    context,
                    'POST',
                    '/agent/reports',
                    input,
                );
                return { content: JSON.stringify(ticket) };
            },
        },
        {
            name: 'cpk_get_ticket',
            description: 'Read a known CPK ticket, its revision, and its published evidence.',
            input: {
                type: 'object',
                properties: { cpk: TICKET_KEY_INPUT },
                required: ['cpk'],
                additionalProperties: false,
            },
            options: { codemode: false },
            async execute({ cpk }, context) {
                const key = requireCpk(cpk);
                const ticket = await reportRequest(
                    endpoint,
                    context,
                    'GET',
                    `/agent/tickets/${key}`,
                );
                return { content: JSON.stringify(ticket) };
            },
        },
        {
            name: 'cpk_update_ticket',
            description:
                'Update an On-Call report using its current detail revision. Move buckets only when requested.',
            input: {
                type: 'object',
                properties: {
                    cpk: TICKET_KEY_INPUT,
                    expected_detail_revision: { type: 'integer', minimum: 1 },
                    changes: {
                        type: 'object',
                        properties: {
                            title: TITLE,
                            body_md: NOTES,
                            report_status: STATUS,
                            sources: SOURCES,
                            bucket: { type: 'string', enum: ['backlog', 'attention'] },
                            priority_rank: { type: ['integer', 'null'], enum: [null, 1, 2, 3] },
                        },
                        additionalProperties: false,
                    },
                },
                required: ['cpk', 'expected_detail_revision', 'changes'],
                additionalProperties: false,
            },
            options: { codemode: false },
            async execute({ cpk, expected_detail_revision, changes }, context) {
                const key = requireCpk(cpk);
                const ticket = await reportRequest(
                    endpoint,
                    context,
                    'PATCH',
                    `/agent/reports/${key}`,
                    {
                        expected_detail_revision,
                        changes,
                    },
                );
                return { content: JSON.stringify(ticket) };
            },
        },
        {
            name: 'cpk_draft_ticket_comment',
            description:
                'Draft a comment or an edit to your own comment on an On-Call report for human approval.',
            input: {
                type: 'object',
                properties: {
                    cpk: TICKET_KEY_INPUT,
                    body_md: { ...NOTES, minLength: 1 },
                    comment_id: { type: 'integer', minimum: 1 },
                },
                required: ['cpk', 'body_md'],
                additionalProperties: false,
            },
            options: { codemode: false },
            async execute({ cpk, body_md, comment_id }, context) {
                const key = requireCpk(cpk);
                const draft = await reportRequest(
                    endpoint,
                    context,
                    'POST',
                    `/agent/reports/${key}/comments`,
                    {
                        body_md,
                        comment_id,
                    },
                );
                return { content: JSON.stringify(draft) };
            },
        },
    ];
}
