ALTER TABLE app_state ADD COLUMN on_call_revision INTEGER NOT NULL DEFAULT 0;

ALTER TABLE ticket_placements ADD COLUMN on_call_bucket TEXT
    CHECK (on_call_bucket IS NULL OR (board = 'on_call' AND on_call_bucket IN ('backlog', 'attention')));
ALTER TABLE ticket_placements ADD COLUMN report_status TEXT
    CHECK (report_status IS NULL OR (board = 'on_call' AND report_status IN ('fyi', 'action_required')));

UPDATE ticket_placements
SET on_call_bucket = 'backlog', report_status = 'fyi'
WHERE board = 'on_call';

CREATE INDEX on_call_active_placement
ON ticket_placements(on_call_bucket, sort_rank, ticket_id)
WHERE board = 'on_call' AND archived_at IS NULL;
