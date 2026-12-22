CREATE TABLE app_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    task_board_revision INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT INTO app_state (id) VALUES (1);

CREATE TABLE task_board_lanes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    position INTEGER NOT NULL UNIQUE
) STRICT;

INSERT INTO task_board_lanes (id, name, position) VALUES
    ('backlog', 'Backlog', 1),
    ('in-progress', 'In progress', 2),
    ('waiting', 'Waiting', 3),
    ('review', 'Review', 4);

CREATE TABLE tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT
        REFERENCES ticket_placements(ticket_id) DEFERRABLE INITIALLY DEFERRED,
    origin TEXT NOT NULL,
    creator TEXT NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    body_md TEXT NOT NULL DEFAULT '',
    row_version INTEGER NOT NULL DEFAULT 1,
    detail_revision INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
) STRICT;

CREATE TABLE ticket_placements (
    ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id),
    board TEXT NOT NULL CHECK (board IN ('task', 'on_call')),
    lane_id TEXT REFERENCES task_board_lanes(id),
    sort_rank INTEGER NOT NULL,
    archived_at INTEGER,
    CHECK (
        (board = 'task' AND lane_id IS NOT NULL)
        OR (board = 'on_call' AND lane_id IS NULL)
    )
) STRICT;

CREATE INDEX task_active_placement ON ticket_placements(lane_id, sort_rank, ticket_id)
    WHERE board = 'task' AND archived_at IS NULL;

CREATE TABLE ticket_events (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    kind TEXT NOT NULL,
    actor TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
) STRICT;
