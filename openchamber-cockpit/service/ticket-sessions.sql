CREATE TABLE ticket_sessions (
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    session_ref TEXT NOT NULL,
    availability TEXT NOT NULL CHECK (availability IN ('available', 'unavailable', 'deleted')),
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    PRIMARY KEY (ticket_id, session_ref)
) STRICT;

CREATE TRIGGER ticket_sessions_modified
AFTER UPDATE OF availability ON ticket_sessions
WHEN OLD.availability IS NOT NEW.availability
BEGIN
    UPDATE ticket_sessions
    SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE ticket_id = NEW.ticket_id AND session_ref = NEW.session_ref;
END;
