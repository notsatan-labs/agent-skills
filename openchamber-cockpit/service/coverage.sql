ALTER TABLE app_state ADD COLUMN coverage_revision INTEGER NOT NULL DEFAULT 0;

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
    UNIQUE (window_id, window_revision, occurrence),
    FOREIGN KEY (window_id, window_revision) REFERENCES coverage_windows(id, revision),
    CHECK ((native_task_id IS NULL) = (next_run_at IS NULL AND last_scheduled_for IS NULL)),
    CHECK (acknowledged = 0 OR attempted_at IS NOT NULL),
    CHECK (acknowledged_task_id IS NULL OR acknowledged = 1),
    CHECK (native_task_id IS NULL OR attempted_at IS NOT NULL),
    CHECK (next_run_at IS NULL OR (next_run_at = starts_at AND last_scheduled_for IS NULL)),
    CHECK (last_scheduled_for IS NULL OR last_scheduled_for = starts_at)
) STRICT;
