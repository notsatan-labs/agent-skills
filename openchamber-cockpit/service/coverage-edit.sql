ALTER TABLE coverage_windows ADD COLUMN staged_at INTEGER
    CHECK (staged_at IS NULL OR staged_at >= 0);

ALTER TABLE coverage_windows ADD COLUMN superseded_at INTEGER
    CHECK (superseded_at IS NULL OR (staged_at IS NULL AND superseded_at >= 0));

CREATE UNIQUE INDEX coverage_one_staged_revision
    ON coverage_windows(id) WHERE staged_at IS NOT NULL;

ALTER TABLE coverage_shifts ADD COLUMN launcher_name TEXT
    CHECK (launcher_name IS NULL OR length(launcher_name) BETWEEN 1 AND 80);

ALTER TABLE coverage_shifts ADD COLUMN retained_mode TEXT
    CHECK (retained_mode IS NULL OR retained_mode IN ('continuous', 'business_hours'));

ALTER TABLE coverage_shifts ADD COLUMN retained_timezone TEXT;

UPDATE coverage_shifts
SET launcher_name = 'On-Call launcher · ' || window_id || ':' || window_revision || ':' || occurrence;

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
