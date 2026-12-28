-- Focus d'avant-séance (NoteFlow) : la base prévient NoteFlow quand une séance est lancée (payload.startedAt posé par
-- l'app), décalée (date ou heure changée) ou supprimée. NoteFlow arrête alors le mode focus lancé avant la séance ;
-- une séance décalée (q=moved, avec l'ancienne date et heure) revient à sa nouvelle heure au prochain envoi de NoteFlow.
create extension if not exists pg_net with schema extensions;

create or replace function public.noteflow_session_changed() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  k text;
  ev record;
  q text;
begin
  if tg_op = 'DELETE' then ev := old; else ev := new; end if;
  if tg_op = 'UPDATE' and new.status = 'planned' and new.payload ? 'startedAt' and not (coalesce(old.payload, '{}'::jsonb) ? 'startedAt') then
    q := 'started';
  elsif tg_op = 'DELETE' and old.status = 'planned' then
    q := 'done';
  elsif tg_op = 'UPDATE' and old.status = 'planned' and new.status = 'planned' and old.start_min is not null
        and (new.date is distinct from old.date or new.start_min is distinct from old.start_min) then
    q := 'moved&d=' || old.date || '&s=' || old.start_min;
  else
    return null;
  end if;
  select noteflow_focus_key into k from profiles where id = ev.user_id;
  if k is not null then
    perform net.http_post(
      url := 'https://ieagkscoaoutrvsgihat.supabase.co/functions/v1/noteflow-focus?q=' || q || '&id=' || ev.id || '&k=' || k,
      body := '{}'::jsonb);
  end if;
  return null;
end $$;

drop trigger if exists noteflow_session_changed on public.events;
create trigger noteflow_session_changed after update of payload, date, start_min or delete on public.events
  for each row execute function public.noteflow_session_changed();

revoke all on function public.noteflow_session_changed() from public, anon, authenticated;
