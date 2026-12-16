-- Rôles :
--   admin    : administre l'app (membres, codes d'invitation)
--   council  : membre du conseil syndical (docs "conseil", sujets syndic)
--   owner    : copropriétaire (documents de la copro)
--   resident : locataire / résident — AUCUN accès aux documents ;
--              annonces, tickets (signalements), discussions uniquement.
CREATE TABLE users (
    id           UUID PRIMARY KEY,
    email        TEXT UNIQUE,
    phone        TEXT,
    display_name TEXT NOT NULL,
    role         TEXT NOT NULL CHECK (role IN ('admin', 'council', 'owner', 'resident')),
    status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'disabled')),
    building     TEXT,            -- ex. "Bâtiment A", "Escalier 2" (cf. COPRO_BUILDINGS)
    apartment    TEXT,            -- ex. "2e étage porte B"
    consent_at   TIMESTAMPTZ,     -- consentement RGPD
    show_contact BOOLEAN NOT NULL DEFAULT FALSE, -- visible dans l'annuaire
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

-- Liens de connexion (magic link). On ne stocke que le hash du jeton.
CREATE TABLE login_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ
);

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- Codes d'invitation (QR code du hall, invitations ciblées).
CREATE TABLE invite_codes (
    code         TEXT PRIMARY KEY,
    label        TEXT NOT NULL,                -- ex. "Affiche hall immeuble gauche"
    role         TEXT NOT NULL CHECK (role IN ('owner', 'resident')),
    auto_approve BOOLEAN NOT NULL DEFAULT FALSE,
    active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by   UUID REFERENCES users(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Annonces / communication.
CREATE TABLE announcements (
    id         UUID PRIMARY KEY,
    author_id  UUID NOT NULL REFERENCES users(id),
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    audience   TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'owners', 'council')),
    pinned     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tickets : signalements des résidents, sujets syndic, projets, tâches.
CREATE TABLE tickets (
    id          UUID PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('incident', 'syndic', 'project', 'task')),
    title       TEXT NOT NULL,
    body        TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'open'
                CHECK (status IN ('open', 'in_progress', 'waiting_syndic', 'done', 'cancelled')),
    priority    TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    -- qui peut voir le ticket ; les résidents ne voient que 'all'
    audience    TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'owners', 'council')),
    location    TEXT,               -- ex. "Escalier 2, 1er étage"
    created_by  UUID NOT NULL REFERENCES users(id),
    assignee_id UUID REFERENCES users(id),
    due_date    DATE,
    source      TEXT,               -- ex. "PV AG 2025 - questions diverses"
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tickets_status_idx ON tickets (status, updated_at DESC);

CREATE TABLE ticket_comments (
    id         UUID PRIMARY KEY,
    ticket_id  UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    author_id  UUID NOT NULL REFERENCES users(id),
    body       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Documents : jamais visibles des résidents.
CREATE TABLE documents (
    id           UUID PRIMARY KEY,
    title        TEXT NOT NULL,
    folder       TEXT NOT NULL,          -- ex. "immeuble/Assemblées Générales"
    visibility   TEXT NOT NULL DEFAULT 'owners' CHECK (visibility IN ('owners', 'council')),
    source       TEXT NOT NULL CHECK (source IN ('upload', 'syndic')),
    source_ref   TEXT,                   -- chemin relatif dans la synchro syndic
    storage_path TEXT NOT NULL,
    sha256       TEXT NOT NULL,
    size_bytes   BIGINT NOT NULL,
    content_type TEXT NOT NULL,
    uploaded_by  UUID REFERENCES users(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source, source_ref)
);
CREATE INDEX documents_folder_idx ON documents (folder);
