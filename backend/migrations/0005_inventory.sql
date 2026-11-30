-- Inventaire : ce qu'on a déjà à la maison (frigo, placards, congélateur…).
CREATE TABLE inventory_items (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    quantity     REAL NOT NULL DEFAULT 1,
    unit         TEXT,                          -- pièce si NULL ; sinon g, kg, L, paquet…
    location     TEXT NOT NULL DEFAULT 'pantry',
    category     TEXT NOT NULL DEFAULT 'other', -- mêmes rayons que la liste de courses
    expires_on   TEXT,                          -- AAAA-MM-JJ
    min_quantity REAL,                          -- en dessous : « il en reste peu »
    note         TEXT,
    updated_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);
CREATE INDEX inventory_location ON inventory_items(location, name COLLATE NOCASE);
CREATE INDEX inventory_expiry ON inventory_items(expires_on);
