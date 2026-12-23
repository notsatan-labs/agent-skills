CREATE TABLE ticket_links (
    from_ticket INTEGER NOT NULL REFERENCES tickets(id),
    to_ticket INTEGER NOT NULL REFERENCES tickets(id),
    kind TEXT NOT NULL CHECK (kind IN ('related', 'blocks', 'parent')),
    actor TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    PRIMARY KEY (from_ticket, to_ticket, kind),
    CHECK (from_ticket <> to_ticket),
    CHECK (kind <> 'related' OR from_ticket < to_ticket)
) STRICT;

CREATE INDEX ticket_links_to ON ticket_links(to_ticket, from_ticket);
