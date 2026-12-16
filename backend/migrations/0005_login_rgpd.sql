-- Connexion sans friction : code à 6 chiffres envoyé avec le lien (à taper sur le téléphone),
-- limité en nombre d'essais. Inscriptions toujours validées par un administrateur.
ALTER TABLE login_tokens
    ADD COLUMN code_hash  TEXT,
    ADD COLUMN attempts   INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Logement indiqué par la personne à l'inscription (numéro de lot), confirmé par l'administrateur.
ALTER TABLE users
    ADD COLUMN requested_lot      TEXT,
    ADD COLUMN requested_relation TEXT CHECK (requested_relation IN ('owner', 'tenant', 'resident'));

-- Plus d'inscription validée automatiquement : toute arrivée passe par un administrateur.
UPDATE invite_codes SET auto_approve = FALSE;
