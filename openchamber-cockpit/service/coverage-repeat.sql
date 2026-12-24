ALTER TABLE coverage_windows ADD COLUMN repeat INTEGER NOT NULL DEFAULT 0
    CHECK (repeat IN (0, 1));
