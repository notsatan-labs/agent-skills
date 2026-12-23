ALTER TABLE app_state ADD COLUMN cards_shift_id INTEGER REFERENCES coverage_shifts(id);
ALTER TABLE app_state ADD COLUMN fleet_revision INTEGER NOT NULL DEFAULT 0 CHECK (fleet_revision >= 0);

ALTER TABLE coverage_shifts ADD COLUMN cards_reset_at INTEGER
    CHECK (cards_reset_at IS NULL OR cards_reset_at >= starts_at);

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
