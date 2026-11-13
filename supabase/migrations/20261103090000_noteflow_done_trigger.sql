-- Séance terminée : la base prévient NoteFlow elle-même (q=done), qui arrête le mode focus lancé par la séance.
-- Côté serveur, ça marche quelle que soit la version de l'app sur le téléphone (mise à jour sur demande) et hors ligne.
create extension if not exists pg_net with schema extensions;

create or replace function public.noteflow_session_done() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  k text;
begin
  select noteflow_focus_key into k from profiles where id = new.user_id;
  if k is not null then
    perform net.http_post(
      url := 'https://ieagkscoaoutrvsgihat.supabase.co/functions/v1/noteflow-focus?q=done&id=' || new.id || '&k=' || k,
      body := '{}'::jsonb);
  end if;
  return new;
end $$;

drop trigger if exists noteflow_session_done on public.events;
create trigger noteflow_session_done after update of status on public.events
  for each row when (new.status = 'done' and old.status is distinct from 'done')
  execute function public.noteflow_session_done();

revoke all on function public.noteflow_session_done() from public, anon, authenticated;
