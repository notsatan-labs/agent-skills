ALTER TABLE tickets ADD COLUMN resolved_at INTEGER;

ALTER TABLE ticket_events ADD COLUMN changed_fields TEXT NOT NULL DEFAULT '[]';

CREATE INDEX ticket_events_by_ticket ON ticket_events(ticket_id, id DESC);

CREATE TRIGGER ticket_touch_on_edit
AFTER UPDATE OF row_version ON tickets
WHEN NEW.row_version <> OLD.row_version
BEGIN
    UPDATE tickets
    SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;
