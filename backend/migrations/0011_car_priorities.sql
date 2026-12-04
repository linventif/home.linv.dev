-- Motifs et priorités partagés. Le motif reste inconnu pour les trajets historiques.
CREATE TABLE car_trip_reasons (
    id       TEXT PRIMARY KEY,
    label    TEXT NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high'))
);
INSERT INTO car_trip_reasons (id, label, priority) VALUES
    ('work', 'Travail', 'high'),
    ('appointment', 'Rendez-vous', 'high'),
    ('school', 'Études', 'high'),
    ('shopping', 'Courses', 'normal'),
    ('family', 'Famille', 'normal'),
    ('sport', 'Sport', 'low'),
    ('leisure', 'Loisirs', 'low'),
    ('other', 'Autre', 'normal');

ALTER TABLE car_trips ADD COLUMN reason_id TEXT REFERENCES car_trip_reasons(id);
ALTER TABLE car_trips ADD COLUMN reason TEXT;
ALTER TABLE car_trips ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high'));
ALTER TABLE car_trips ADD COLUMN public_transport_impossible INTEGER NOT NULL DEFAULT 0 CHECK (public_transport_impossible IN (0, 1));
ALTER TABLE car_trips ADD COLUMN cancellation_reason TEXT;
ALTER TABLE car_trips ADD COLUMN superseded_by TEXT REFERENCES car_trips(id) ON DELETE SET NULL;

-- Une notification reste consultable même sans abonnement Web Push.
CREATE TABLE car_notifications (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trip_id    TEXT NOT NULL REFERENCES car_trips(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at    TEXT
);
CREATE INDEX car_notifications_user ON car_notifications(user_id, read_at, created_at);
