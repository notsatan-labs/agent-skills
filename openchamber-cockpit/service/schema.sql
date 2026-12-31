CREATE TABLE app_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    task_board_revision INTEGER NOT NULL DEFAULT 0,
    on_call_revision INTEGER NOT NULL DEFAULT 0,
    coverage_revision INTEGER NOT NULL DEFAULT 0,
    cards_shift_id INTEGER REFERENCES coverage_shifts(id),
    fleet_revision INTEGER NOT NULL DEFAULT 0 CHECK (fleet_revision >= 0)
) STRICT;

CREATE TABLE task_board_lanes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    position INTEGER NOT NULL UNIQUE
) STRICT;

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
    updated_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    resolved_at INTEGER,
    observed_at INTEGER,
    trigger_id TEXT,
    finding_key TEXT
) STRICT;

CREATE TABLE ticket_placements (
    ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id),
    board TEXT NOT NULL CHECK (board IN ('task', 'on_call')),
    lane_id TEXT REFERENCES task_board_lanes(id),
    sort_rank INTEGER NOT NULL,
    archived_at INTEGER,
    deleted_at INTEGER,
    priority_rank INTEGER
        CHECK (priority_rank IN (1, 2, 3)),
    on_call_bucket TEXT
        CHECK (on_call_bucket IS NULL OR (board = 'on_call' AND on_call_bucket IN ('backlog', 'attention'))),
    report_status TEXT
        CHECK (report_status IS NULL OR (board = 'on_call' AND report_status IN ('fyi', 'action_required'))),
    CHECK (
        (board = 'task' AND lane_id IS NOT NULL)
        OR (board = 'on_call' AND lane_id IS NULL)
    )
) STRICT;

CREATE INDEX task_active_placement ON ticket_placements(lane_id, sort_rank, ticket_id)
    WHERE board = 'task' AND archived_at IS NULL AND deleted_at IS NULL;

CREATE TABLE ticket_events (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    changed_fields TEXT NOT NULL DEFAULT '[]'
) STRICT;

CREATE INDEX ticket_events_by_ticket ON ticket_events(ticket_id, id DESC);

CREATE TRIGGER ticket_touch_on_edit
AFTER UPDATE OF row_version ON tickets
WHEN NEW.row_version <> OLD.row_version
BEGIN
    UPDATE tickets
    SET updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE id = NEW.id;
END;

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
    PRIMARY KEY (ticket_id, sprint_id),
    FOREIGN KEY (ticket_id, placement_board) REFERENCES ticket_placements(ticket_id, board)
) STRICT;

CREATE INDEX sprint_memberships_by_sprint ON sprint_memberships(sprint_id, ticket_id);

CREATE TABLE tags (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    normalized_name TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
) STRICT;

CREATE TABLE ticket_tags (
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    tag_id INTEGER NOT NULL REFERENCES tags(id),
    PRIMARY KEY (ticket_id, tag_id)
) STRICT;

CREATE INDEX ticket_tags_by_tag ON ticket_tags(tag_id, ticket_id);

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

CREATE TABLE ticket_links (
    from_ticket INTEGER NOT NULL REFERENCES tickets(id),
    to_ticket INTEGER NOT NULL REFERENCES tickets(id),
    kind TEXT NOT NULL CHECK (kind IN ('related', 'blocks', 'parent')),
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    PRIMARY KEY (from_ticket, to_ticket, kind),
    CHECK (from_ticket <> to_ticket),
    CHECK (kind <> 'related' OR from_ticket < to_ticket)
) STRICT;

CREATE INDEX ticket_links_to ON ticket_links(to_ticket, from_ticket);

CREATE TABLE ticket_sessions (
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    session_ref TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    PRIMARY KEY (ticket_id, session_ref)
) STRICT;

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

CREATE INDEX on_call_active_placement
ON ticket_placements(on_call_bucket, sort_rank, ticket_id)
WHERE board = 'on_call' AND archived_at IS NULL AND deleted_at IS NULL;

CREATE TABLE coverage_windows (
    id TEXT PRIMARY KEY CHECK (length(id) = 36),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    mode TEXT NOT NULL CHECK (mode IN ('continuous', 'business_hours')),
    timezone TEXT NOT NULL,
    date_range INTEGER NOT NULL CHECK (date_range IN (0, 1)),
    starts_on TEXT NOT NULL,
    starts_at_time TEXT NOT NULL,
    ends_on TEXT NOT NULL,
    ends_at_time TEXT NOT NULL,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
    project_id TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_digest TEXT NOT NULL CHECK (length(prompt_digest) = 64),
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    cancelled_at INTEGER CHECK (cancelled_at IS NULL OR cancelled_at >= 0)
) STRICT;

CREATE TABLE coverage_shifts (
    id INTEGER PRIMARY KEY,
    window_id TEXT NOT NULL REFERENCES coverage_windows(id),
    occurrence INTEGER NOT NULL CHECK (occurrence > 0),
    mode TEXT NOT NULL CHECK (mode IN ('continuous', 'business_hours')),
    timezone TEXT NOT NULL,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
    launcher_name TEXT NOT NULL CHECK (length(launcher_name) BETWEEN 1 AND 80),
    native_task_id TEXT,
    disabled_at INTEGER CHECK (disabled_at IS NULL OR disabled_at >= 0),
    lead_session_id TEXT CHECK (lead_session_id IS NULL OR length(lead_session_id) BETWEEN 5 AND 124),
    lead_registered_at INTEGER CHECK (
        (lead_session_id IS NULL AND lead_registered_at IS NULL)
        OR (lead_session_id IS NOT NULL AND lead_registered_at IS NOT NULL)
    ),
    cards_reset_at INTEGER,
    wind_down_task_id TEXT,
    ended_at INTEGER CHECK (ended_at IS NULL OR (ended_at >= starts_at AND ended_at <= ends_at)),
    wind_down_requested_at INTEGER,
    wind_down_completed_at INTEGER,
    sessions_stopped_at INTEGER,
    effective_ends_at INTEGER GENERATED ALWAYS AS (coalesce(ended_at, ends_at)) VIRTUAL,
    UNIQUE (window_id, occurrence)
) STRICT;

CREATE UNIQUE INDEX coverage_lead_session
    ON coverage_shifts(lead_session_id) WHERE lead_session_id IS NOT NULL;
CREATE INDEX coverage_shifts_by_window ON coverage_shifts(window_id, starts_at);

CREATE TABLE fleet_runs (
    id INTEGER PRIMARY KEY,
    shift_id INTEGER NOT NULL REFERENCES coverage_shifts(id),
    worker_session_id TEXT NOT NULL CHECK (length(worker_session_id) BETWEEN 5 AND 124),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    summary TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 600),
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'sleeping', 'finished')),
    schedule_id TEXT CHECK (schedule_id IS NULL OR length(schedule_id) BETWEEN 1 AND 120),
    reported_at INTEGER,
    hidden_at INTEGER,
    UNIQUE (shift_id, worker_session_id)
) STRICT;

CREATE TABLE worker_automations (
    worker_id INTEGER NOT NULL REFERENCES fleet_runs(id),
    automation_id TEXT NOT NULL CHECK (length(automation_id) BETWEEN 1 AND 80),
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
    report_token TEXT NOT NULL UNIQUE CHECK (length(report_token) = 64),
    outcome TEXT CHECK (outcome IS NULL OR outcome IN ('ok', 'updated', 'failed')),
    detail TEXT CHECK (detail IS NULL OR length(detail) <= 400),
    last_run_at INTEGER,
    last_success_at INTEGER,
    CHECK ((outcome IS NULL) = (last_run_at IS NULL)),
    CHECK (last_success_at IS NULL OR (last_run_at IS NOT NULL AND last_success_at <= last_run_at)),
    PRIMARY KEY (worker_id, automation_id)
) STRICT;

INSERT INTO app_state (id) VALUES (1);

INSERT INTO task_board_lanes (id, name, position) VALUES
    ('backlog', 'Backlog', 1),
    ('in-progress', 'In progress', 2),
    ('waiting', 'Waiting', 3),
    ('review', 'Review', 4);
