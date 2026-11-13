-- Clé du mode focus NoteFlow (envoyée par NoteFlow à chaque synchro) : une séance finie arrête le focus qu'elle lançait.
-- Comme le reste du profil, seul le joueur la voit (RLS) ; la fonction « noteflow » s'en sert pour prévenir NoteFlow.
alter table public.profiles add column if not exists noteflow_focus_key text;
