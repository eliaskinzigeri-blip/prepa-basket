-- Liaison avec NoteFlow (emploi du temps Pronote + routine) : jeton personnel, comme TrackFit
alter table public.profiles
  add column if not exists noteflow_token uuid not null default gen_random_uuid(),
  add column if not exists noteflow_synced_at timestamptz;
create unique index if not exists profiles_noteflow_token_key on public.profiles (noteflow_token);
