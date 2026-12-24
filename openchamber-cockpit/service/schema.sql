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
    WHERE board = 'task' AND archived_at IS NULL;

CREATE TABLE ticket_events (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id),
    kind TEXT NOT NULL,
    actor TEXT NOT NULL,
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
    removed_at INTEGER,
    PRIMARY KEY (ticket_id, sprint_id),
    FOREIGN KEY (ticket_id, placement_board) REFERENCES ticket_placements(ticket_id, board)
) STRICT;

CREATE INDEX live_sprint_memberships ON sprint_memberships(sprint_id, ticket_id)
    WHERE removed_at IS NULL;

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
    actor TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    PRIMARY KEY (from_ticket, to_ticket, kind),
    CHECK (from_ticket <> to_ticket),
    CHECK (kind <> 'related' OR from_ticket < to_ticket)
) STRICT;

CREATE INDEX ticket_links_to ON ticket_links(to_ticket, from_ticket);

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
WHERE board = 'on_call' AND archived_at IS NULL;

CREATE TABLE coverage_windows (
    id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    request_fields TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('continuous', 'business_hours')),
    timezone TEXT NOT NULL,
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
    cancellation_requested_at INTEGER
        CHECK (cancellation_requested_at IS NULL OR cancellation_requested_at >= 0),
    cancelled_at INTEGER
        CHECK (
            cancelled_at IS NULL OR
            (cancellation_requested_at IS NOT NULL AND cancelled_at >= cancellation_requested_at)
        ),
    staged_at INTEGER
        CHECK (staged_at IS NULL OR staged_at >= 0),
    superseded_at INTEGER
        CHECK (superseded_at IS NULL OR (staged_at IS NULL AND superseded_at >= 0)),
    wind_down_cancel_shift_id INTEGER REFERENCES coverage_shifts(id)
        CHECK (wind_down_cancel_shift_id IS NULL OR cancellation_requested_at IS NOT NULL),
    date_range INTEGER NOT NULL DEFAULT 0
        CHECK (date_range IN (0, 1)),
    PRIMARY KEY (id, revision)
) STRICT;

CREATE TABLE coverage_shifts (
    id INTEGER PRIMARY KEY,
    window_id TEXT NOT NULL,
    window_revision INTEGER NOT NULL,
    occurrence INTEGER NOT NULL CHECK (occurrence > 0),
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
    attempted_at INTEGER,
    rejected_at INTEGER,
    acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (acknowledged IN (0, 1)),
    acknowledged_task_id TEXT,
    native_task_id TEXT,
    next_run_at INTEGER,
    last_scheduled_for INTEGER,
    disable_attempted_at INTEGER
        CHECK (disable_attempted_at IS NULL OR (native_task_id IS NOT NULL AND disable_attempted_at >= 0)),
    disabled_at INTEGER
        CHECK (
            disabled_at IS NULL OR
            (native_task_id IS NOT NULL AND disabled_at >= coalesce(disable_attempted_at, 0))
        ),
    missed_at INTEGER
        CHECK (
            missed_at IS NULL OR
            (native_task_id IS NOT NULL AND disabled_at IS NULL AND missed_at >= starts_at)
        ),
    launcher_name TEXT
        CHECK (launcher_name IS NULL OR length(launcher_name) BETWEEN 1 AND 80),
    retained_mode TEXT
        CHECK (retained_mode IS NULL OR retained_mode IN ('continuous', 'business_hours')),
    retained_timezone TEXT,
    lead_session_id TEXT
        CHECK (lead_session_id IS NULL OR length(lead_session_id) BETWEEN 5 AND 124),
    lead_registered_at INTEGER
        CHECK (
            (lead_session_id IS NULL AND lead_registered_at IS NULL)
            OR (lead_session_id IS NOT NULL AND lead_registered_at IS NOT NULL AND lead_registered_at >= starts_at)
        ),
    cards_reset_at INTEGER
        CHECK (cards_reset_at IS NULL OR cards_reset_at >= starts_at),
    wind_down_requested_at INTEGER
        CHECK (wind_down_requested_at IS NULL OR (
            lead_session_id IS NOT NULL AND wind_down_requested_at >= starts_at AND wind_down_requested_at < ends_at
        )),
    wind_down_delivery TEXT
        CHECK (
            (wind_down_requested_at IS NULL AND wind_down_delivery IS NULL)
            OR (wind_down_requested_at IS NOT NULL AND wind_down_delivery IS NOT NULL
                AND wind_down_delivery IN ('accepted', 'failed', 'unconfirmed'))
        ),
    effective_ends_at INTEGER GENERATED ALWAYS AS (
        CASE WHEN wind_down_delivery = 'accepted' THEN wind_down_requested_at ELSE ends_at END
    ) VIRTUAL,
    UNIQUE (window_id, window_revision, occurrence),
    FOREIGN KEY (window_id, window_revision) REFERENCES coverage_windows(id, revision),
    CHECK ((native_task_id IS NULL) = (next_run_at IS NULL AND last_scheduled_for IS NULL)),
    CHECK (acknowledged = 0 OR attempted_at IS NOT NULL),
    CHECK (acknowledged_task_id IS NULL OR acknowledged = 1),
    CHECK (native_task_id IS NULL OR attempted_at IS NOT NULL),
    CHECK (next_run_at IS NULL OR (next_run_at = starts_at AND last_scheduled_for IS NULL)),
    CHECK (last_scheduled_for IS NULL OR last_scheduled_for = starts_at)
) STRICT;

CREATE UNIQUE INDEX coverage_one_staged_revision
    ON coverage_windows(id) WHERE staged_at IS NOT NULL;

CREATE TABLE coverage_edit_actions (
    id INTEGER PRIMARY KEY,
    window_id TEXT NOT NULL,
    window_revision INTEGER NOT NULL CHECK (window_revision > 1),
    kind TEXT NOT NULL CHECK (kind IN ('move', 'disable', 'arm')),
    previous_shift_id INTEGER REFERENCES coverage_shifts(id),
    next_shift_id INTEGER REFERENCES coverage_shifts(id),
    attempted_at INTEGER CHECK (attempted_at IS NULL OR attempted_at >= 0),
    confirmed_at INTEGER CHECK (confirmed_at IS NULL OR confirmed_at >= coalesce(attempted_at, 0)),
    skipped_at INTEGER CHECK (
        skipped_at IS NULL OR (attempted_at IS NULL AND confirmed_at IS NOT NULL AND confirmed_at = skipped_at)
    ),
    kept_original INTEGER NOT NULL DEFAULT 0 CHECK (kept_original = 0 OR (kept_original = 1 AND skipped_at IS NOT NULL AND previous_shift_id IS NOT NULL)),
    disable_result TEXT CHECK (
        disable_result IS NULL OR ((kind = 'disable' OR skipped_at IS NOT NULL) AND disable_result IN ('disabled', 'missed') AND confirmed_at IS NOT NULL)
    ),
    FOREIGN KEY (window_id, window_revision) REFERENCES coverage_windows(id, revision),
    UNIQUE (window_id, window_revision, previous_shift_id),
    UNIQUE (window_id, window_revision, next_shift_id),
    CHECK (
        (kind = 'move' AND previous_shift_id IS NOT NULL AND next_shift_id IS NOT NULL)
        OR (kind = 'disable' AND previous_shift_id IS NOT NULL AND next_shift_id IS NULL)
        OR (kind = 'arm' AND previous_shift_id IS NULL AND next_shift_id IS NOT NULL)
    )
) STRICT;

CREATE TABLE coverage_retained_shifts (
    window_id TEXT NOT NULL,
    window_revision INTEGER NOT NULL,
    shift_id INTEGER NOT NULL REFERENCES coverage_shifts(id),
    PRIMARY KEY (window_id, window_revision, shift_id),
    FOREIGN KEY (window_id, window_revision) REFERENCES coverage_windows(id, revision)
) STRICT;

CREATE VIEW coverage_revision_shifts AS
    SELECT window_id, window_revision, id AS shift_id FROM coverage_shifts
    UNION ALL
    SELECT window_id, window_revision, shift_id FROM coverage_retained_shifts;

CREATE VIEW coverage_effective_windows AS
    SELECT window.*, max(window.ends_at, coalesce((
        SELECT max(shift.ends_at) FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = window.id AND membership.window_revision = window.revision
            AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
    ), window.ends_at)) AS effective_ends_at
    FROM coverage_windows AS window;

CREATE UNIQUE INDEX coverage_lead_session
    ON coverage_shifts(lead_session_id) WHERE lead_session_id IS NOT NULL;

CREATE TABLE fleet_runs (
    id INTEGER PRIMARY KEY,
    shift_id INTEGER NOT NULL REFERENCES coverage_shifts(id),
    worker_session_id TEXT NOT NULL CHECK (length(worker_session_id) BETWEEN 5 AND 124),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    summary TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 600),
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'sleeping', 'finished')),
    reported_at INTEGER,
    hidden_at INTEGER,
    UNIQUE (shift_id, worker_session_id)
) STRICT;

CREATE TABLE worker_automations (
    worker_id INTEGER NOT NULL REFERENCES fleet_runs(id),
    automation_id TEXT NOT NULL CHECK (length(automation_id) BETWEEN 1 AND 80),
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
    outcome TEXT CHECK (outcome IS NULL OR outcome IN ('succeeded', 'failed')),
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
