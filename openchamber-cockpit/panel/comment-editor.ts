import type { TicketComments } from '../contracts.ts';
import { errorMessage, getElement, showError } from './dom.ts';

type CommentDraft =
    | { action: 'edit'; comment_id: number; expected_body_md: string | null }
    | { action: 'rewrite'; comment_id: number; pending_token: string };

export function connectCommentEditor(
    change: (key: string, input: Record<string, unknown>) => Promise<TicketComments>,
    reload: (key: string) => Promise<TicketComments>,
    onChanged: () => void,
) {
    const section = getElement('ticket-comments', HTMLFieldSetElement);
    const list = getElement('comment-list', HTMLElement);
    const label = getElement('comment-label', HTMLElement);
    const body = getElement('comment-body', HTMLTextAreaElement);
    const save = getElement('post-comment', HTMLButtonElement);
    const cancel = getElement('cancel-comment', HTMLButtonElement);
    const refresh = getElement('refresh-comments', HTMLButtonElement);
    const error = getElement('comment-error', HTMLElement);
    let key: string | undefined;
    let generation = 0;
    let draft: CommentDraft | undefined;

    function resetComposer() {
        draft = undefined;
        label.textContent = 'Comment';
        body.value = '';
        save.textContent = 'Post comment';
        cancel.hidden = true;
    }

    function editComposer(action: CommentDraft, text: string, title: string, submit: string) {
        if (body.value.trim()) {
            showError(error, 'Post or clear the current comment draft before editing another.');
            return;
        }
        draft = action;
        body.value = text;
        label.textContent = title;
        save.textContent = submit;
        cancel.hidden = false;
        showError(error);
        body.focus();
    }

    function button(text: string, action: () => void) {
        const control = document.createElement('button');
        control.type = 'button';
        control.textContent = text;
        control.addEventListener('click', action);
        return control;
    }

    function preserveStaleDraft(snapshot: TicketComments) {
        if (!draft) return;
        const current = snapshot.comments.find(({ id }) => id === draft?.comment_id);
        const stillCurrent =
            draft.action === 'edit'
                ? current?.body_md === draft.expected_body_md
                : current?.pending_token === draft.pending_token;
        if (stillCurrent) return;
        draft = undefined;
        label.textContent = 'Comment';
        save.textContent = 'Post comment';
        showError(
            error,
            'The original comment or draft changed. Your text is kept as a separate comment.',
        );
    }

    function render(snapshot: TicketComments) {
        list.replaceChildren(
            ...snapshot.comments.map((comment) => {
                const article = document.createElement('article');
                article.className = 'ticket-comment';
                const author = document.createElement('p');
                author.className = 'comment-meta';
                author.textContent =
                    comment.author === 'human' ? 'You' : `Agent · ${comment.author.slice(0, 14)}`;
                author.title = comment.author;
                author.textContent += ` · ${new Date(comment.created_at).toLocaleString()}`;
                if (comment.approved_by) author.textContent += ' · approved by you';
                if (comment.updated_at !== null)
                    author.textContent += ` · edited ${new Date(comment.updated_at).toLocaleString()}`;
                article.append(author);
                if (comment.body_md !== null) {
                    const posted = document.createElement('p');
                    posted.className = 'comment-text';
                    posted.textContent = comment.body_md;
                    article.append(posted);
                    if (comment.author === 'human') {
                        article.append(
                            button('Edit comment', () => {
                                editComposer(
                                    {
                                        action: 'edit',
                                        comment_id: comment.id,
                                        expected_body_md: comment.body_md,
                                    },
                                    posted.textContent ?? '',
                                    'Edit comment',
                                    'Save comment',
                                );
                            }),
                        );
                    }
                }
                if (comment.pending_token && comment.pending_body_md !== null) {
                    const pending = document.createElement('section');
                    pending.className = 'pending-comment';
                    const heading = document.createElement('h4');
                    heading.textContent = `Pending agent ${comment.body_md === null ? 'comment' : 'edit'} · ${key}`;
                    const text = document.createElement('p');
                    text.className = 'comment-text';
                    text.textContent = comment.pending_body_md;
                    const controls = document.createElement('div');
                    controls.className = 'actions';
                    const target = { comment_id: comment.id, pending_token: comment.pending_token };
                    controls.append(
                        button(
                            'Approve & post',
                            () => void submit({ ...target, action: 'approve' }),
                        ),
                        button('Decline', () => void submit({ ...target, action: 'decline' })),
                        button('Rewrite', () => {
                            editComposer(
                                { ...target, action: 'rewrite' },
                                text.textContent ?? '',
                                'Rewrite as your comment',
                                'Post your comment',
                            );
                        }),
                    );
                    pending.append(heading, text, controls);
                    article.append(pending);
                }
                return article;
            }),
        );
    }

    async function submit(input?: Record<string, unknown>, clearComposer = false) {
        if (!key || section.disabled) return;
        const current = generation;
        section.disabled = true;
        refresh.hidden = true;
        showError(error);
        try {
            const snapshot = input ? await change(key, input) : await reload(key);
            if (generation !== current) return;
            render(snapshot);
            if (clearComposer) resetComposer();
            else preserveStaleDraft(snapshot);
            onChanged();
        } catch (failure) {
            if (generation === current) {
                showError(error, errorMessage(failure, 'Could not update the comments.'));
                refresh.hidden = false;
            }
        } finally {
            if (generation === current) section.disabled = false;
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
        set(ticketKey?: string, snapshot?: TicketComments) {
            ++generation;
            key = ticketKey;
            section.hidden = !ticketKey;
            section.disabled = false;
            refresh.hidden = true;
            resetComposer();
            showError(error);
            render(snapshot ?? { detail_revision: 0, comments: [] });
        },
        hasPending: () => section.disabled || Boolean(body.value.trim()),
    };
}
