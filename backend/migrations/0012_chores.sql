-- Tâches récurrentes : calendrier local de la maison et validations partagées.
CREATE TABLE chores (
    id               TEXT PRIMARY KEY,
    title            TEXT NOT NULL,
    description      TEXT,
    frequency        TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
    interval         INTEGER NOT NULL DEFAULT 1 CHECK (interval BETWEEN 1 AND 365),
    start_date       TEXT NOT NULL,
    next_due         TEXT NOT NULL,
    due_time         TEXT,
    assigned_to      TEXT REFERENCES users(id) ON DELETE SET NULL,
    paused           INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
    schedule_version INTEGER NOT NULL DEFAULT 1,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);
CREATE INDEX chores_due ON chores(paused, next_due, due_time);

CREATE TABLE chore_completions (
    id               TEXT PRIMARY KEY,
    chore_id         TEXT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
    due_date         TEXT NOT NULL,
    next_due_after   TEXT NOT NULL,
    schedule_version INTEGER NOT NULL,
    user_id          TEXT REFERENCES users(id) ON DELETE SET NULL,
    completed_at     TEXT NOT NULL,
    UNIQUE (chore_id, due_date)
);
CREATE INDEX chore_completions_history ON chore_completions(chore_id, completed_at DESC, id);
