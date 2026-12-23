export class TaskBoardError extends Error {
    readonly status: 400 | 403 | 404 | 409;

    constructor(message: string, status: 400 | 403 | 404 | 409 = 400) {
        super(message);
        this.status = status;
    }
}
