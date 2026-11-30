-- Photos jointes aux signalements (fichiers dans UPLOAD_DIR/issues/<id>).
CREATE TABLE issue_photos (
    id         TEXT PRIMARY KEY,
    issue_id   TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
    mime       TEXT NOT NULL,
    size       INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX issue_photos_issue ON issue_photos(issue_id, created_at);
