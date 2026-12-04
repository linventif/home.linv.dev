-- Un journal commun conserve les actions prévues et les gestes spontanés.
CREATE TABLE chore_log_entries (
    id            TEXT PRIMARY KEY,
    title         TEXT NOT NULL,
    user_id       TEXT REFERENCES users(id) ON DELETE SET NULL,
    source        TEXT NOT NULL CHECK (source IN ('chore', 'quick')),
    chore_id      TEXT REFERENCES chores(id) ON DELETE SET NULL,
    completion_id TEXT UNIQUE REFERENCES chore_completions(id) ON DELETE SET NULL,
    completed_at  TEXT NOT NULL,
    undone_at     TEXT,
    request_id    TEXT,
    UNIQUE (user_id, request_id)
);
CREATE INDEX chore_log_entries_day ON chore_log_entries(undone_at, completed_at DESC, id);
CREATE INDEX chore_log_entries_chore ON chore_log_entries(chore_id);

-- Reprendre les validations existantes sans changer leur date ni leur auteur.
INSERT INTO chore_log_entries (id, title, user_id, source, chore_id, completion_id, completed_at)
SELECT 'chore-' || h.id, c.title, h.user_id, 'chore', h.chore_id, h.id, h.completed_at
FROM chore_completions h JOIN chores c ON c.id = h.chore_id;
