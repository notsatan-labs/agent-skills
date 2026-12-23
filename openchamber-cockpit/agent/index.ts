import { request } from 'node:http';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { readReportingAddress, reportingFile } from '../service/reporting-address.ts';
import { parseTicketId } from '../ticket-key.ts';

const UNAVAILABLE =
    'The reporting service is unavailable. Open the chat in the Desktop instance running the extension.';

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

function attach(endpoint: string, cpk: string, sessionID: string, signal: AbortSignal) {
    const { port, token } = readReportingAddress(endpoint);
    const body = JSON.stringify({ cpk, session_ref: sessionID });
    return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
        const call = request(
            {
                hostname: '127.0.0.1',
                port,
                path: '/agent/attach-chat',
                method: 'POST',
                agent: false,
                headers: {
                    authorization: `Bearer ${token}`,
                    'content-type': 'application/json',
                    'content-length': Buffer.byteLength(body),
                },
                signal,
            },
            (reply) => {
                let content = '';
                reply.setEncoding('utf8');
                reply.on('error', reject);
                reply.on('data', (part: string) => {
                    content += part;
                    if (content.length > 4096)
                        reply.destroy(new Error('Invalid reporting response.'));
                });
                reply.once('end', () => {
                    try {
                        resolve({ status: reply.statusCode ?? 0, data: JSON.parse(content) });
                    } catch (error) {
                        reject(error);
                    }
                });
            },
        );
        call.once('error', reject);
        call.end(body);
    });
}

export function attachChatTool(endpoint: string) {
    return {
        name: 'cpk_attach_chat',
        description: 'Link this chat to the CPK ticket the user specifies.',
        input: {
            type: 'object',
            properties: { cpk: { type: 'string', description: 'Ticket key, such as CPK:42.' } },
            required: ['cpk'],
            additionalProperties: false,
        },
        options: { codemode: false },
        async execute(
            input: Record<string, unknown>,
            context: { sessionID: string; signal: AbortSignal },
        ) {
            const id = parseTicketId(input.cpk);
            if (id === null) throw new Error('Enter a ticket key such as CPK:42.');
            const cpk = `CPK:${id}`;
            let reply: Awaited<ReturnType<typeof attach>>;
            try {
                reply = await attach(
                    endpoint,
                    cpk,
                    context.sessionID,
                    AbortSignal.any([context.signal, AbortSignal.timeout(5000)]),
                );
            } catch {
                context.signal.throwIfAborted();
                throw new Error(UNAVAILABLE);
            }
            const result = reply.data;
            if (reply.status === 404) throw new Error(`Ticket ${cpk} not found.`);
            if (
                reply.status !== 200 ||
                !result ||
                typeof result !== 'object' ||
                !('key' in result) ||
                result.key !== cpk ||
                !('attached' in result) ||
                typeof result.attached !== 'boolean'
            ) {
                throw new Error(UNAVAILABLE);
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
            edit: (tools: { add: (tool: ReturnType<typeof attachChatTool>) => void }) => void,
        ) => Promise<unknown>;
    };
};

export default {
    id: 'cpk-reporting',
    async setup(ctx: PluginContext) {
        const file = managedReportingFile(process.env.OPENCODE_CONFIG);
        if (!file) return;
        await ctx.tool.transform((tools) => tools.add(attachChatTool(file)));
    },
};
