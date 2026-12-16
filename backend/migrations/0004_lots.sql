-- Lots de la copropriété (état descriptif de division) et leurs occupants.
-- Les lots sont importés depuis <STORAGE_DIR>/site/lots.json (propre à chaque copro, non versionné).
CREATE TABLE lots (
    id         UUID PRIMARY KEY,
    number     TEXT NOT NULL UNIQUE,      -- numéro de lot de l'EDD (« 12 »)
    kind       TEXT NOT NULL CHECK (kind IN ('appartement', 'cave', 'garage', 'parking', 'autre')),
    building   TEXT,                      -- bâtiment (« A »)
    stair      TEXT,                      -- escalier / cage (« 1 »)
    floor      TEXT,                      -- étage (« RDC », « 1er », « Combles »)
    label      TEXT NOT NULL,             -- nature du lot (« Appartement T3 A »)
    tantiemes  INTEGER,                   -- quote-part des parties communes générales
    note       TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Qui est rattaché à quel lot : propriétaire, locataire ou simple résident (conjoint, enfant…).
CREATE TABLE lot_occupants (
    lot_id     UUID NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    relation   TEXT NOT NULL CHECK (relation IN ('owner', 'tenant', 'resident')),
    since      DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (lot_id, user_id, relation)
);
CREATE INDEX lot_occupants_user ON lot_occupants(user_id);
