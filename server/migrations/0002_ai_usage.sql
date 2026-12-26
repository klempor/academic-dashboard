-- Daily counters that keep syllabus reading inside the free AI quota.
-- user_id is '*' for the whole service.
CREATE TABLE ai_usage (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
