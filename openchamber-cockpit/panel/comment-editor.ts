import type { TicketComment, TicketComments } from '../contracts.ts';
import { errorMessage, getElement, h, showError } from './dom.ts';

type CommentEditDraft = { action: 'edit'; comment_id: number; expected_body_md: string };

const commentTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});
const commentUpdatedTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
});
const earlierCommentTime = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});
const earlierUpdatedTime = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
});

function commentTimestamp(timestamp: number) {
    const date = new Date(timestamp);
    const sameDay = date.toDateString() === new Date().toDateString();
    return h(
        'time',
        { attrs: { datetime: date.toISOString(), title: date.toLocaleString() } },
        (sameDay ? commentTime : earlierCommentTime).format(date),
    );
}

function updatedBadge(timestamp: number) {
    const date = new Date(timestamp);
    const sameDay = date.toDateString() === new Date().toDateString();
    const formatted = (sameDay ? commentUpdatedTime : earlierUpdatedTime).format(date);
    return h(
        'span',
        { className: 'comment-updated', attrs: { title: `Updated at ${formatted}` } },
        'updated',
    );
}

export function connectCommentEditor(
    change: (key: string, input: Record<string, unknown>) => Promise<TicketComments>,
    reload: (key: string) => Promise<TicketComments>,
    onChanged?: () => void,
    prefix = '',
) {
    const section = getElement(`${prefix}ticket-comments`, HTMLFieldSetElement);
    const dialog = section.closest('dialog');
    const composer = getElement(`${prefix}comment-composer`, HTMLFieldSetElement);
    const list = getElement(`${prefix}comment-list`, HTMLElement);
    const label = getElement(`${prefix}comment-label`, HTMLElement);
    const body = getElement(`${prefix}comment-body`, HTMLTextAreaElement);
    const save = getElement(`${prefix}post-comment`, HTMLButtonElement);
    const cancel = getElement(`${prefix}cancel-comment`, HTMLButtonElement);
    const refresh = getElement(`${prefix}refresh-comments`, HTMLButtonElement);
    const error = getElement(`${prefix}comment-error`, HTMLElement);
    let key: string | undefined;
    let generation = 0;
    let draft: CommentEditDraft | undefined;

    function setBusy(busy: boolean) {
        section.disabled = busy;
        composer.disabled = busy;
    }

    function resetComposer() {
        draft = undefined;
        label.textContent = 'Comment';
        body.value = '';
        body.rows = 1;
        label.classList.add('visually-hidden');
        save.textContent = 'Post comment';
        cancel.hidden = true;
    }

    function editComposer(action: CommentEditDraft, text: string) {
        if (body.value.trim()) {
            showError(error, 'Post or clear the current comment draft before editing another.');
            return;
        }
        draft = action;
        body.value = text;
        body.rows = 3;
        label.textContent = 'Edit comment';
        label.classList.remove('visually-hidden');
        save.textContent = 'Save comment';
        cancel.hidden = false;
        showError(error);
        body.focus();
    }

    function preserveStaleDraft(comments: TicketComment[]) {
        if (!draft) return;
        const current = comments.find(({ id }) => id === draft?.comment_id);
        if (current?.body_md === draft.expected_body_md) return;
        draft = undefined;
        label.textContent = 'Comment';
        save.textContent = 'Post comment';
        showError(error, 'The original comment changed. Your text is kept as a separate comment.');
    }

    function render(comments: TicketComment[]) {
        list.replaceChildren(
            ...comments.map((comment) => {
                const author = h(
                    'strong',
                    { attrs: { title: comment.author } },
                    comment.author === 'human' ? 'You' : `Agent (${comment.author.slice(0, 14)})`,
                );
                const metadata = h(
                    'p',
                    { className: 'comment-meta' },
                    author,
                    ' · ',
                    commentTimestamp(comment.created_at),
                    comment.updated_at !== comment.created_at && ' · ',
                    comment.updated_at !== comment.created_at && updatedBadge(comment.updated_at),
                );
                const posted = h('p', { className: 'comment-text' }, comment.body_md);
                const editButton =
                    comment.author === 'human'
                        ? h('button', { attrs: { type: 'button' } }, 'Edit comment')
                        : null;
                editButton?.addEventListener('click', () => {
                    editComposer(
                        {
                            action: 'edit',
                            comment_id: comment.id,
                            expected_body_md: comment.body_md,
                        },
                        comment.body_md,
                    );
                });
                return h('article', { className: 'ticket-comment' }, metadata, posted, editButton);
            }),
        );
    }

    async function submit(input?: Record<string, unknown>, clearComposer = false) {
        if (!key || section.disabled) return;
        const current = generation;
        if (input) dialog?.setAttribute('closedby', 'closerequest');
        setBusy(true);
        refresh.hidden = true;
        showError(error);
        try {
            const snapshot = input ? await change(key, input) : await reload(key);
            if (generation !== current) return;
            render(snapshot.comments);
            if (clearComposer) resetComposer();
            else preserveStaleDraft(snapshot.comments);
            onChanged?.();
        } catch (failure) {
            if (generation === current) {
                showError(error, errorMessage(failure, 'Could not update the comments.'));
                refresh.hidden = false;
            }
        } finally {
            if (generation === current) {
                if (input) dialog?.setAttribute('closedby', 'any');
                setBusy(false);
            }
        }
    }

    save.addEventListener('click', () => {
        if (!body.value.trim()) {
            showError(error, 'Enter a comment.');
            body.focus();
            return;
        }
        void submit({ ...(draft ?? { action: 'post' }), body_md: body.value }, true);
    });
    cancel.addEventListener('click', resetComposer);
    refresh.addEventListener('click', () => void submit());

    return {
        setBusy,
        isBusy: () => section.disabled,
        refresh(snapshot: TicketComments) {
            preserveStaleDraft(snapshot.comments);
            render(snapshot.comments);
        },
        set(ticketKey?: string, snapshot?: TicketComments) {
            ++generation;
            dialog?.setAttribute('closedby', 'any');
            key = ticketKey;
            section.hidden = !ticketKey;
            composer.hidden = !ticketKey;
            setBusy(false);
            refresh.hidden = true;
            resetComposer();
            showError(error);
            render(snapshot?.comments ?? []);
        },
        hasPending: () => section.disabled || Boolean(body.value.trim()),
    };
}
