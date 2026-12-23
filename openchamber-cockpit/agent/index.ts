import { basename, dirname, isAbsolute, join } from 'node:path';
import { reportingFile } from '../service/reporting-address.ts';
import { reportTools, requireCpk, TICKET_KEY_INPUT } from './report-tools.ts';
import { type ReportingTool, reportRequest } from './reporting-client.ts';

function managedReportingFile(config: string | undefined) {
    if (!config || !isAbsolute(config) || basename(config) !== 'opencode.managed.json') return;
    // Desktop injects this path after applying user environment overrides. Adopted
    // workers keep the old instance directory under the same profile.
    const instance = dirname(config);
    const instances = dirname(instance);
    const run = dirname(instances);
    if (basename(run) !== 'run' || basename(instances) !== 'instances') return;
    if (!/^\d+(?:-[a-f0-9-]{36})?$/.test(basename(instance))) return;
    return reportingFile(join(dirname(run), 'guest-data', 'cockpit'));
}

export function attachChatTool(endpoint: string): ReportingTool {
    return {
        name: 'cpk_attach_chat',
        description: 'Link this chat to the CPK ticket the user specifies.',
        input: {
            type: 'object',
            properties: { cpk: TICKET_KEY_INPUT },
            required: ['cpk'],
            additionalProperties: false,
        },
        options: { codemode: false },
        async execute(input, context) {
            const cpk = requireCpk(input.cpk);
            const result = await reportRequest(endpoint, context, 'POST', '/agent/attach-chat', {
                cpk,
            });
            if (result.key !== cpk || typeof result.attached !== 'boolean') {
                throw new Error('The reporting service did not confirm the chat attachment.');
            }
            return {
                content: result.attached
                    ? `Linked this chat to ${cpk}.`
                    : `This chat is already linked to ${cpk}.`,
            };
        },
    };
}

type PluginContext = {
    tool: {
        transform: (
            edit: (tools: { add: (tool: ReportingTool) => void }) => void,
        ) => Promise<unknown>;
    };
};

export default {
    id: 'cpk-reporting',
    async setup(ctx: PluginContext) {
        const file = managedReportingFile(process.env.OPENCODE_CONFIG);
        if (!file) return;
        await ctx.tool.transform((tools) => {
            tools.add(attachChatTool(file));
            for (const tool of reportTools(file)) tools.add(tool);
        });
    },
};
