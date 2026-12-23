import type { TicketSource } from './contracts.ts';

function knownPath({ hostname, pathname }: URL, kind: TicketSource['kind']): string | null {
    const jiraIssue = kind === 'jira' && /\/browse\/[A-Z][A-Z0-9_]*-\d+\/?$/i.test(pathname);
    const pullRequest =
        kind === 'pr' &&
        ((hostname === 'github.com' && /^\/[^/]+\/[^/]+\/pull\/\d+\/?$/.test(pathname)) ||
            /\/-\/merge_requests\/\d+\/?$/.test(pathname) ||
            (hostname === 'bitbucket.org' &&
                /^\/[^/]+\/[^/]+\/pull-requests\/\d+\/?$/.test(pathname)));
    if (jiraIssue || pullRequest) return pathname.replace(/\/$/, '');
    if (kind === 'confluence') {
        return (
            pathname.match(/^(.*\/wiki\/spaces\/[^/]+\/pages\/\d+)(?:\/[^/]*)?\/?$/)?.[1] ?? null
        );
    }
    return null;
}

export function sourceKindForChat(
    value: string,
    type: 'issue' | 'change',
): TicketSource['kind'] | null {
    const url = URL.parse(value);
    if (!url) return null;
    if (type === 'change') return knownPath(url, 'pr') ? 'pr' : null;
    if (knownPath(url, 'jira')) return 'jira';
    return knownPath(url, 'confluence') ? 'confluence' : null;
}

export function normalizeSourceUrl(value: unknown, kind: TicketSource['kind']): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!/^https?:\/\//i.test(text) || text.length > 2048 || text.includes('\\')) return null;
    for (const character of text) {
        const code = character.charCodeAt(0);
        if (code < 32 || code === 127) return null;
    }
    const url = URL.parse(text);
    if (!url || url.username || url.password) return null;

    const pathname = knownPath(url, kind);
    if (pathname) {
        url.pathname = pathname;
        url.search = url.search
            .slice(1)
            .split('&')
            .filter((part) => !part.startsWith('utm_'))
            .join('&');
    }
    return url.href.length <= 2048 ? url.href : null;
}
