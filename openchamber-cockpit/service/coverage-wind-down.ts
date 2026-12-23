import type { prepareCoverageWindDown } from './coverage-wind-down-store.ts';
import { sendWindDownPrompt } from './desktop-control.ts';

export async function endCoverageShift(
    board: ReturnType<typeof prepareCoverageWindDown>,
    directory: string,
    instanceId: string,
    window: string,
    shift: number,
    revision: unknown,
    cancelWindow = false,
) {
    const request = board.reserveWindDown(window, shift, revision, cancelWindow);
    if (!request.send) return request.receipt;
    const { requestedAt, ...target } = request.send;
    const delivery = await sendWindDownPrompt(directory, instanceId, target, () => {
        board.assertWindDownActive(window, shift, requestedAt);
    });
    return board.finishWindDown(window, shift, requestedAt, delivery);
}
