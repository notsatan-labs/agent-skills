ALTER TABLE coverage_windows ADD COLUMN date_range INTEGER NOT NULL DEFAULT 0
    CHECK (date_range IN (0, 1));

UPDATE coverage_windows SET date_range = 1 WHERE starts_on <> ends_on;
