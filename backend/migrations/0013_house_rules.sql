-- Des règles durables et faciles à retrouver, distinctes des notes et des tâches.
CREATE TABLE house_rules (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL DEFAULT '',
    category   TEXT NOT NULL DEFAULT 'house' CHECK (category IN ('house', 'cars', 'animals', 'other')),
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX house_rules_category ON house_rules(category, updated_at);

INSERT INTO house_rules (id, title, body, category, created_at, updated_at)
VALUES ('parking-reverse', 'Stationnement', 'Se garer systématiquement en marche arrière.', 'cars',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
