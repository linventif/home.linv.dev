-- Partage rapide : textes / liens à copier et photos. Les fichiers sont dans UPLOAD_DIR/<id>.
CREATE TABLE clips (
    id         TEXT PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('text', 'file')),
    text       TEXT,                           -- contenu (texte) ou légende (fichier)
    file_name  TEXT,
    mime       TEXT,
    size       INTEGER,
    pinned     INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX clips_created ON clips(pinned DESC, created_at DESC);
