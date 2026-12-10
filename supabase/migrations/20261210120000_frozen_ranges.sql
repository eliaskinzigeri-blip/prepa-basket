-- Jours protégés (venus de NoteFlow) : périodes où Prépa Basket ne modifie plus rien (aucune séance ajoutée, déplacée
-- ou supprimée par la régénération du programme, aucun déplacement automatique). NoteFlow les envoie à chaque synchronisation.
-- Format : [{"start": "2026-12-19", "end": "2027-01-03", "label": "Vacances de Noël"}] (bornes comprises).
alter table public.profiles
  add column if not exists frozen_ranges jsonb not null default '[]'::jsonb;
