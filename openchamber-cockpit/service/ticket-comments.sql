CREATE TABLE ticket_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    author TEXT NOT NULL,
    body_md TEXT,
    pending_body_md TEXT,
    pending_token TEXT,
    approved_by TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at INTEGER,
    CHECK (body_md IS NOT NULL OR pending_body_md IS NOT NULL),
    CHECK ((pending_body_md IS NULL) = (pending_token IS NULL))
) STRICT;

CREATE INDEX ticket_comments_by_ticket ON ticket_comments(ticket_id, id);
CREATE INDEX ticket_comments_pending ON ticket_comments(ticket_id) WHERE pending_token IS NOT NULL;

CREATE TRIGGER ticket_comments_edited
AFTER UPDATE OF body_md ON ticket_comments
WHEN OLD.body_md IS NOT NULL AND OLD.body_md IS NOT NEW.body_md
BEGIN
    UPDATE ticket_comments
    SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;
