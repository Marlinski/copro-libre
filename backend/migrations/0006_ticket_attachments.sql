-- Pièces jointes des sujets (photos, devis, factures) : ce sont des documents de la copro,
-- rangés dans « Sujets/<titre du sujet> » et visibles selon l'audience du sujet.
ALTER TABLE documents ADD COLUMN ticket_id UUID REFERENCES tickets(id) ON DELETE CASCADE;
CREATE INDEX documents_ticket_idx ON documents (ticket_id);
ALTER TABLE documents DROP CONSTRAINT documents_source_check;
ALTER TABLE documents ADD CONSTRAINT documents_source_check CHECK (source IN ('upload', 'syndic', 'ticket'));
ALTER TABLE ticket_events DROP CONSTRAINT ticket_events_kind_check;
ALTER TABLE ticket_events ADD CONSTRAINT ticket_events_kind_check
    CHECK (kind IN ('created', 'status', 'assigned', 'unassigned', 'priority', 'attachment', 'attachment_removed'));
