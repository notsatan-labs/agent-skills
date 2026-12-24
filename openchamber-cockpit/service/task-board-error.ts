type BoardErrorStatus = 400 | 403 | 404 | 409 | 503;

export class TaskBoardError extends Error {
    readonly status: BoardErrorStatus;

    constructor(message: string, status: BoardErrorStatus = 400) {
        super(message);
        this.status = status;
    }
}

export function isSessionId(value: unknown): value is string {
    return typeof value === 'string' && /^ses_[a-z0-9_-]{1,120}$/i.test(value);
}
