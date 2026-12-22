CREATE TABLE sprints (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL CHECK (ends_on >= starts_on),
    timezone TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
) STRICT;

CREATE TRIGGER sprint_touch_on_edit
AFTER UPDATE OF name, starts_on, ends_on, timezone ON sprints
WHEN NEW.name <> OLD.name OR NEW.starts_on <> OLD.starts_on
    OR NEW.ends_on <> OLD.ends_on OR NEW.timezone <> OLD.timezone
BEGIN
    UPDATE sprints
    SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;

CREATE UNIQUE INDEX placement_ticket_and_board ON ticket_placements(ticket_id, board);

CREATE TABLE sprint_memberships (
    ticket_id INTEGER NOT NULL,
    placement_board TEXT NOT NULL DEFAULT 'task' CHECK (placement_board = 'task'),
    sprint_id INTEGER NOT NULL REFERENCES sprints(id),
    joined_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    removed_at INTEGER,
    PRIMARY KEY (ticket_id, sprint_id),
    FOREIGN KEY (ticket_id, placement_board) REFERENCES ticket_placements(ticket_id, board)
) STRICT;

CREATE INDEX live_sprint_memberships ON sprint_memberships(sprint_id, ticket_id)
    WHERE removed_at IS NULL;
