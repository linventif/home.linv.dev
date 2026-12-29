-- A phone stops receiving notifications as soon as its session ends. NULL: subscribed before this version, the app
-- fills it in the next time it opens.
ALTER TABLE push_subscriptions ADD COLUMN session TEXT REFERENCES sessions(token_hash) ON DELETE CASCADE;
CREATE INDEX push_subscriptions_session ON push_subscriptions(session);
