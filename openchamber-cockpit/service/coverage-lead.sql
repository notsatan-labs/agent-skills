ALTER TABLE coverage_shifts ADD COLUMN lead_session_id TEXT
    CHECK (lead_session_id IS NULL OR length(lead_session_id) BETWEEN 5 AND 124);

ALTER TABLE coverage_shifts ADD COLUMN lead_registered_at INTEGER
    CHECK (
        (lead_session_id IS NULL AND lead_registered_at IS NULL)
        OR (lead_session_id IS NOT NULL AND lead_registered_at IS NOT NULL AND lead_registered_at >= starts_at)
    );

CREATE UNIQUE INDEX coverage_lead_session
    ON coverage_shifts(lead_session_id) WHERE lead_session_id IS NOT NULL;
