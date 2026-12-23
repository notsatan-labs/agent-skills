ALTER TABLE coverage_shifts ADD COLUMN wind_down_requested_at INTEGER
    CHECK (wind_down_requested_at IS NULL OR (
        lead_session_id IS NOT NULL AND wind_down_requested_at >= starts_at AND wind_down_requested_at < ends_at
    ));

ALTER TABLE coverage_shifts ADD COLUMN wind_down_delivery TEXT
    CHECK (
        (wind_down_requested_at IS NULL AND wind_down_delivery IS NULL)
        OR (wind_down_requested_at IS NOT NULL AND wind_down_delivery IS NOT NULL
            AND wind_down_delivery IN ('accepted', 'failed', 'unconfirmed'))
    );

ALTER TABLE coverage_shifts ADD COLUMN effective_ends_at INTEGER GENERATED ALWAYS AS (
    CASE WHEN wind_down_delivery = 'accepted' THEN wind_down_requested_at ELSE ends_at END
) VIRTUAL;

ALTER TABLE coverage_windows ADD COLUMN wind_down_cancel_shift_id INTEGER REFERENCES coverage_shifts(id)
    CHECK (wind_down_cancel_shift_id IS NULL OR cancellation_requested_at IS NOT NULL);
