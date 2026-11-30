-- Verrou de l'appli et vérification renforcée (empreinte / passkey) par session.
ALTER TABLE sessions ADD COLUMN verified_at TEXT;   -- dernière vérification forte (passkey, ou mot de passe sans passkey)
ALTER TABLE sessions ADD COLUMN active_at TEXT;     -- dernière activité (verrou après inactivité)
ALTER TABLE users ADD COLUMN lock_minutes INTEGER;  -- NULL = pas de verrou

-- Groupes : « family » voit tout, « extended » (entourage : petit(e) ami(e), nounou…) seulement les
-- sections autorisées dans les réglages (clé extended_features).
ALTER TABLE users ADD COLUMN member_group TEXT NOT NULL DEFAULT 'family' CHECK (member_group IN ('family', 'extended'));
ALTER TABLE users ADD COLUMN relation TEXT;         -- libellé libre : père, fille, petit ami…

-- Coffre : liens utiles, codes, wifi, mots de passe communs. Le secret est chiffré (crypto.rs).
CREATE TABLE vault_entries (
    id         TEXT PRIMARY KEY,
    kind       TEXT NOT NULL DEFAULT 'password' CHECK (kind IN ('link', 'password', 'code', 'wifi', 'note')),
    title      TEXT NOT NULL,
    url        TEXT,
    username   TEXT,                -- identifiant, ou nom du réseau wifi
    secret_enc TEXT,                -- base64(nonce ‖ chiffré) ; NULL pour un simple lien
    notes      TEXT,
    protected  INTEGER NOT NULL DEFAULT 1, -- « fort » : lecture/modification seulement après empreinte
    audience   TEXT NOT NULL DEFAULT 'family' CHECK (audience IN ('family', 'all')), -- 'all' : visible aussi par l'étendu
    pinned     INTEGER NOT NULL DEFAULT 0,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
