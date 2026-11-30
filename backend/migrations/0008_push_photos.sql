-- Notifications push (Web Push) et photos (voitures, profils).

CREATE TABLE push_subscriptions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint     TEXT NOT NULL UNIQUE,
    p256dh       TEXT NOT NULL,
    auth         TEXT NOT NULL,
    user_agent   TEXT,
    created_at   TEXT NOT NULL,
    last_used_at TEXT
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- Préférences : une ligne seulement pour les événements désactivés / réactivés (défaut : activé).
CREATE TABLE notification_prefs (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event   TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    PRIMARY KEY (user_id, event)
);

-- Notifications déjà envoyées (rappels, retards) pour ne pas les répéter.
CREATE TABLE sent_notifications (
    key     TEXT PRIMARY KEY,
    sent_at TEXT NOT NULL
);

ALTER TABLE cars ADD COLUMN photo_at TEXT;    -- date de la photo (sert aussi à invalider le cache)
ALTER TABLE users ADD COLUMN avatar_at TEXT;
