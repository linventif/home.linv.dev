-- Règles d'alerte par appareil et incidents persistants jusqu'à résolution manuelle.
ALTER TABLE devices ADD COLUMN alert_rules TEXT NOT NULL DEFAULT '[]';

CREATE TABLE device_alerts (
    id                TEXT PRIMARY KEY,
    device_id         TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    event             TEXT NOT NULL,
    title             TEXT NOT NULL,
    body              TEXT NOT NULL,
    trigger_count     INTEGER NOT NULL DEFAULT 1,
    last_triggered_at TEXT NOT NULL,
    created_at        TEXT NOT NULL,
    resolved_at       TEXT,
    resolved_by       TEXT REFERENCES users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX device_alerts_active ON device_alerts(device_id, event) WHERE resolved_at IS NULL;
CREATE INDEX device_alerts_history ON device_alerts(resolved_at, last_triggered_at);
