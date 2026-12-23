ALTER TABLE coverage_windows ADD COLUMN cancellation_requested_at INTEGER
    CHECK (cancellation_requested_at IS NULL OR cancellation_requested_at >= 0);

ALTER TABLE coverage_windows ADD COLUMN cancelled_at INTEGER
    CHECK (
        cancelled_at IS NULL OR
        (cancellation_requested_at IS NOT NULL AND cancelled_at >= cancellation_requested_at)
    );

ALTER TABLE coverage_shifts ADD COLUMN disable_attempted_at INTEGER
    CHECK (disable_attempted_at IS NULL OR (native_task_id IS NOT NULL AND disable_attempted_at >= 0));

ALTER TABLE coverage_shifts ADD COLUMN disabled_at INTEGER
    CHECK (
        disabled_at IS NULL OR
        (native_task_id IS NOT NULL AND disabled_at >= coalesce(disable_attempted_at, 0))
    );

ALTER TABLE coverage_shifts ADD COLUMN missed_at INTEGER
    CHECK (
        missed_at IS NULL OR
        (native_task_id IS NOT NULL AND disabled_at IS NULL AND missed_at >= starts_at)
    );
