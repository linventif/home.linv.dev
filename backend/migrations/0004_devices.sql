-- Appareils connectés (ESP32, scripts, box domotique…) déclarés par un admin.
-- Chaque appareil a sa propre clé (préfixe dev_, hachée), publie son état et récupère ses commandes.

CREATE TABLE devices (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    kind          TEXT NOT NULL DEFAULT 'other',
    description   TEXT,
    token_hash    TEXT NOT NULL UNIQUE,
    token_prefix  TEXT NOT NULL,
    actions       TEXT NOT NULL DEFAULT '[]',  -- JSON [{key, label, payload?, confirm?}]
    disabled      INTEGER NOT NULL DEFAULT 0,
    last_seen_at  TEXT,
    last_ip       TEXT,
    last_state    TEXT,                        -- dernier JSON publié
    created_at    TEXT NOT NULL
);

CREATE TABLE device_states (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id  TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    state      TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX device_states_device ON device_states(device_id, created_at);

CREATE TABLE device_commands (
    id           TEXT PRIMARY KEY,
    device_id    TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    action       TEXT NOT NULL,
    payload      TEXT,                          -- JSON transmis tel quel à l'appareil
    status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'done', 'failed', 'expired')),
    result       TEXT,
    requested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL,
    delivered_at TEXT,
    completed_at TEXT
);
CREATE INDEX device_commands_pending ON device_commands(device_id, status, created_at);
