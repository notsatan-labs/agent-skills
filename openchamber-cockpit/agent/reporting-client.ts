import { request } from 'node:http';
import { readReportingAddress } from '../service/reporting-address.ts';

const MAX_RESPONSE = 1024 * 1024;
const UNAVAILABLE =
    'The reporting service is unavailable. Open the chat in the Desktop instance running the extension.';

export type ReportingContext = { sessionID: string; signal: AbortSignal };

export type ReportingTool = {
    name: string;
    description: string;
    input: {
        type: 'object';
        properties: Record<string, object>;
        required: string[];
        additionalProperties: false;
    };
    options: { codemode: false };
    execute: (
        input: Record<string, unknown>,
        context: ReportingContext,
    ) => Promise<{ content: string }>;
};

export async function reportRequest(
    endpoint: string,
    context: ReportingContext,
    method: 'GET' | 'POST' | 'PATCH',
    path: `/agent/${string}`,
    input?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    let reply: { status: number; data: unknown };
    try {
        const { port, token } = readReportingAddress(endpoint);
        const body = input === undefined ? undefined : JSON.stringify(input);
        const signal = AbortSignal.any([context.signal, AbortSignal.timeout(5000)]);
        reply = await new Promise<typeof reply>((resolve, reject) => {
            const call = request(
                {
                    hostname: '127.0.0.1',
                    port,
                    path,
                    method,
                    agent: false,
                    headers: {
                        authorization: `Bearer ${token}`,
                        'x-reporting-session': context.sessionID,
                        ...(body === undefined
                            ? {}
                            : {
                                  'content-type': 'application/json',
                                  'content-length': Buffer.byteLength(body),
                              }),
                    },
                    signal,
                },
                (response) => {
                    const chunks: Buffer[] = [];
                    let size = 0;
                    response.on('error', reject);
                    response.on('data', (part: Buffer) => {
                        size += part.length;
                        if (size > MAX_RESPONSE)
                            response.destroy(new Error('Large reporting response.'));
                        else chunks.push(part);
                    });
                    response.once('end', () => {
                        try {
                            resolve({
                                status: response.statusCode ?? 0,
                                data: JSON.parse(Buffer.concat(chunks).toString('utf8')),
                            });
                        } catch (error) {
                            reject(error);
                        }
                    });
                },
            );
            call.once('error', reject);
            call.end(body);
        });
    } catch {
        context.signal.throwIfAborted();
        throw new Error(UNAVAILABLE);
    }
    const { data, status } = reply;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(UNAVAILABLE);
    if (status === 200 || status === 201) return data as Record<string, unknown>;
    if (
        [400, 403, 404, 409].includes(status) &&
        'error' in data &&
        typeof data.error === 'string'
    ) {
        throw new Error(data.error);
    }
    throw new Error(UNAVAILABLE);
}
