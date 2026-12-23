CREATE TABLE ticket_sources (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    kind TEXT NOT NULL CHECK (kind IN ('jira', 'pr', 'confluence')),
    url TEXT NOT NULL,
    title TEXT,
    context TEXT,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    UNIQUE (ticket_id, url)
) STRICT;

CREATE TRIGGER ticket_sources_modified
AFTER UPDATE OF kind, title, context ON ticket_sources
WHEN OLD.kind IS NOT NEW.kind OR OLD.title IS NOT NEW.title OR OLD.context IS NOT NEW.context
BEGIN
    UPDATE ticket_sources
    SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;
