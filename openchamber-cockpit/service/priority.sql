ALTER TABLE ticket_placements ADD COLUMN priority_rank INTEGER
    CHECK (priority_rank IN (1, 2, 3));
