-- One conversation for the whole house. Integer ids give the reading order and the read marker.
CREATE TABLE messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
);
ALTER TABLE users ADD COLUMN chat_read_id INTEGER NOT NULL DEFAULT 0;
