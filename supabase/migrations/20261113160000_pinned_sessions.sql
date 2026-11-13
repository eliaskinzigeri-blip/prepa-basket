-- Séance déplacée à la main dans Prépa Basket : NoteFlow ne la déplace plus jamais.
-- Quand l'élève change la date ou l'heure (glisser dans le calendrier, « Changer d'horaire », créneau
-- bloqué, fatigue du jour), la séance passe en source « manual » et est épinglée (payload.pinned) ;
-- la marque « avancée par NoteFlow » est retirée. La fonction noteflow ne prend que les séances
-- « program » non épinglées. Ses propres déplacements (clé de service, sans utilisateur) ne comptent pas.
-- Effet voulu : la régénération du programme garde aussi les séances déplacées à la main.
create or replace function public.pin_moved_event() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.date is distinct from old.date or new.start_min is distinct from old.start_min) then
    if old.source = 'program' then new.source := 'manual'; end if;
    new.payload := (coalesce(new.payload, '{}'::jsonb) - 'noteflow') || jsonb_build_object('pinned', true);
  end if;
  return new;
end;
$$;

drop trigger if exists pin_moved_event on public.events;
create trigger pin_moved_event
  before update of date, start_min on public.events
  for each row execute function public.pin_moved_event();
