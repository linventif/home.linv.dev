-- Hub familial : schéma initial.
-- Toutes les dates sont stockées en RFC 3339 UTC (TEXT), les identifiants sont des UUID (TEXT).

CREATE TABLE users (
    id             TEXT PRIMARY KEY,            -- UUID, sert aussi de "user handle" WebAuthn
    username       TEXT NOT NULL UNIQUE COLLATE NOCASE, -- identifiant de connexion
    email          TEXT UNIQUE COLLATE NOCASE,  -- facultatif (connexion par code e-mail si SMTP)
    name           TEXT NOT NULL,
    color          TEXT NOT NULL DEFAULT '#6366f1',
    role           TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    password_hash  TEXT,
    disabled       INTEGER NOT NULL DEFAULT 0,
    calendar_token TEXT NOT NULL UNIQUE,        -- jeton du flux ICS exporté
    created_at     TEXT NOT NULL,
    last_login_at  TEXT
);

CREATE TABLE sessions (
    token_hash   TEXT PRIMARY KEY,              -- sha256 du jeton du cookie
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    method       TEXT NOT NULL,                 -- password | email | passkey
    user_agent   TEXT,
    created_at   TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at   TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE email_codes (
    email      TEXT PRIMARY KEY COLLATE NOCASE,
    code_hash  TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE passkeys (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    credential_id TEXT NOT NULL UNIQUE,         -- base64url
    passkey       TEXT NOT NULL,                -- webauthn_rs::Passkey sérialisé en JSON
    created_at    TEXT NOT NULL,
    last_used_at  TEXT
);
CREATE INDEX passkeys_user ON passkeys(user_id);

CREATE TABLE api_tokens (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    prefix       TEXT NOT NULL,                 -- début du jeton, pour l'identifier dans l'UI
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL,
    last_used_at TEXT
);

-- Voitures ------------------------------------------------------------------

CREATE TABLE cars (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    plate      TEXT,
    color      TEXT NOT NULL DEFAULT '#64748b',
    seats      INTEGER,
    mileage    INTEGER,                         -- dernier kilométrage connu
    notes      TEXT,
    archived   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE car_trips (
    id           TEXT PRIMARY KEY,
    car_id       TEXT NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT NOT NULL CHECK (status IN ('planned', 'ongoing', 'done', 'cancelled')),
    start_at     TEXT NOT NULL,                 -- départ (prévu ou réel)
    end_at       TEXT,                          -- retour prévu
    returned_at  TEXT,                          -- retour réel
    destination  TEXT,
    note         TEXT,
    km_start     INTEGER,
    km_end       INTEGER,
    fuel_low     INTEGER NOT NULL DEFAULT 0,    -- "plus beaucoup d'essence" signalé au retour
    created_at   TEXT NOT NULL
);
CREATE INDEX car_trips_car ON car_trips(car_id, start_at);

-- Agenda --------------------------------------------------------------------

CREATE TABLE calendar_feeds (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    url          TEXT NOT NULL,
    category     TEXT NOT NULL DEFAULT 'work',
    last_sync_at TEXT,
    last_error   TEXT,
    created_at   TEXT NOT NULL
);

CREATE TABLE events (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title            TEXT NOT NULL,
    description      TEXT,
    location         TEXT,
    category         TEXT NOT NULL DEFAULT 'personal',
    start_at         TEXT NOT NULL,
    end_at           TEXT NOT NULL,
    all_day          INTEGER NOT NULL DEFAULT 0,
    private          INTEGER NOT NULL DEFAULT 0, -- les autres voient seulement "Occupé"
    recurrence       TEXT CHECK (recurrence IN ('daily', 'weekly', 'biweekly', 'monthly')),
    recurrence_until TEXT,
    feed_id          TEXT REFERENCES calendar_feeds(id) ON DELETE CASCADE,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);
CREATE INDEX events_range ON events(start_at, end_at);
CREATE INDEX events_feed ON events(feed_id);

-- Notes communes ------------------------------------------------------------

CREATE TABLE notes (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    kind       TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'checklist')),
    items      TEXT NOT NULL DEFAULT '[]',      -- JSON [{id, text, done}] pour les checklists
    color      TEXT,
    pinned     INTEGER NOT NULL DEFAULT 0,
    archived   INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Signalements --------------------------------------------------------------

CREATE TABLE issues (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    description TEXT,
    category    TEXT NOT NULL DEFAULT 'other',
    location    TEXT,
    priority    TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
    reported_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX issues_status ON issues(status, created_at);

CREATE TABLE issue_comments (
    id         TEXT PRIMARY KEY,
    issue_id   TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- Divers --------------------------------------------------------------------

CREATE TABLE activity (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
    kind       TEXT NOT NULL,                   -- car | event | note | issue | auth | admin
    summary    TEXT NOT NULL,
    entity_id  TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX activity_created ON activity(created_at);

CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
