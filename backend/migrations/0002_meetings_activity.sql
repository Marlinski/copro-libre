-- Réunions (conseil syndical, réunions entre copropriétaires…) dont découlent des sujets.
CREATE TABLE meetings (
    id         UUID PRIMARY KEY,
    title      TEXT NOT NULL,
    held_on    DATE NOT NULL,
    attendees  TEXT NOT NULL DEFAULT '',   -- texte libre : tous les participants n'ont pas de compte
    notes      TEXT NOT NULL DEFAULT '',   -- compte-rendu
    audience   TEXT NOT NULL DEFAULT 'owners' CHECK (audience IN ('all', 'owners', 'council')),
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE tickets ADD COLUMN meeting_id UUID REFERENCES meetings(id) ON DELETE SET NULL;
CREATE INDEX tickets_meeting_idx ON tickets (meeting_id);

-- Un commentaire peut être marqué « À savoir » : information clé, affichée en tête du sujet.
ALTER TABLE ticket_comments ADD COLUMN is_info BOOLEAN NOT NULL DEFAULT FALSE;

-- Journal des mises à jour d'un sujet (création, prise en charge, changements de statut…).
CREATE TABLE ticket_events (
    id         UUID PRIMARY KEY,
    ticket_id  UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    actor_id   UUID NOT NULL REFERENCES users(id),
    kind       TEXT NOT NULL CHECK (kind IN ('created', 'status', 'assigned', 'unassigned', 'priority')),
    detail     TEXT,      -- ex. nouveau statut, nom de la personne assignée
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, created_at);

-- Bouille de chaque membre : NULL = initiales. Sinon "doodle" (bonhomme dessiné) ou "emoji:🦊".
ALTER TABLE users ADD COLUMN avatar TEXT;
-- Couleur choisie (clé de palette : sun, green, sky, brick, plum, sand…). NULL = couleur dérivée du nom.
ALTER TABLE users ADD COLUMN avatar_color TEXT;
