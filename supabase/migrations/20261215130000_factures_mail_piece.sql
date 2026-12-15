-- 2026-12-15 — factures.mail_piece : identifiant stable de la pièce jointe Gmail (messageId:attachmentId)
-- d'où provient une facture importée depuis « À vérifier (mails) ». Sert à l'ANTI-DOUBLON : réimporter la
-- MÊME pièce (même mail + même PJ) ne recrée pas de facture, même si l'OCR n'a pas relu le n° de facture.
-- Purement ADDITIF (colonne nullable + index partiel) → aucune perte, aucune réécriture de données.
-- Idempotent (IF NOT EXISTS) → rejouable à chaque mise à jour de PR (staging) sans effet de bord.

alter table public.factures add column if not exists mail_piece text;

create index if not exists idx_factures_mail_piece
  on public.factures (societe, mail_piece)
  where mail_piece is not null;

-- Rollback (manuel, si jamais nécessaire) :
--   drop index if exists public.idx_factures_mail_piece;
--   alter table public.factures drop column if exists mail_piece;
