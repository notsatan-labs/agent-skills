export function parseTicketId(value: unknown): number | null {
    if (typeof value !== 'string') return null;
    const match = /^CPK[:-]([1-9]\d*)$/i.exec(value.trim());
    const id = Number(match?.[1]);
    return Number.isSafeInteger(id) ? id : null;
}
