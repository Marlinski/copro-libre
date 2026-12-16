-- Les pièces jointes arrivent avec un message du fil (comme dans une discussion) ;
-- elles restent rattachées au sujet et rangées dans Documents › Sujets.
ALTER TABLE documents ADD COLUMN comment_id UUID REFERENCES ticket_comments(id) ON DELETE SET NULL;
