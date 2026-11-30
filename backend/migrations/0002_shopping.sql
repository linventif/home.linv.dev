-- Liste de courses partagée. Les articles achetés puis « vidés » restent en base (cleared = 1) :
-- ils servent d'historique pour les suggestions et pour deviner le rayon.

CREATE TABLE shopping_items (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    quantity   TEXT,
    category   TEXT NOT NULL DEFAULT 'other',
    note       TEXT,
    added_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
    checked    INTEGER NOT NULL DEFAULT 0,
    checked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    checked_at TEXT,
    cleared    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX shopping_active ON shopping_items(cleared, checked);
CREATE INDEX shopping_name ON shopping_items(name COLLATE NOCASE);
