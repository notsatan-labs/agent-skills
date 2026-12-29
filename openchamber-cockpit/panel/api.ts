import { type HostClient, HostRequestError } from '@openchamber/sdk';
import { TicketChangedError } from './dom.ts';

export class ResourceNotFoundError extends Error {}
export class InvalidTicketDraftError extends Error {}

export function createServiceRequest(host: HostClient) {
    return async function request<T>(
        method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
        path: string,
        data?: object,
        query?: Record<string, string>,
    ): Promise<T> {
        let result: { status: number; body: string };
        try {
            result = await host.serviceRequest({
                method,
                path,
                ...(data === undefined ? {} : { body: JSON.stringify(data) }),
                ...(query === undefined ? {} : { query }),
            });
        } catch (error) {
            if (error instanceof HostRequestError && error.code === 'NO_SERVICE') {
                throw new Error('Allow the service in Settings → Extensions, then refresh.');
            }
            throw new Error('The service did not respond. Try Refresh.');
        }
        let body: unknown;
        try {
            body = JSON.parse(result.body);
        } catch {
            throw new Error('The service returned an unreadable response.');
        }
        if (result.status >= 400) {
            const message =
                body &&
                typeof body === 'object' &&
                'error' in body &&
                typeof body.error === 'string'
                    ? body.error
                    : 'Could not complete the request.';
            if (
                method === 'POST' &&
                path === '/tickets' &&
                (result.status === 400 || result.status === 404)
            )
                throw new InvalidTicketDraftError(message);
            if (result.status === 409) throw new TicketChangedError(message);
            if (result.status === 404) throw new ResourceNotFoundError(message);
            throw new Error(message);
        }
        return body as T;
    };
}
