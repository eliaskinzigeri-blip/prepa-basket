-- « Ma vaisselle » : tailles mesurées à la règle (cm, ml)
create table public.vaisselle (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('assiette','bol','couvert')),
  nom text not null check (char_length(nom) between 1 and 40),
  diametre numeric check (diametre > 0 and diametre <= 60),
  fond numeric check (fond > 0 and fond <= 60),
  profondeur numeric check (profondeur > 0 and profondeur <= 30),
  contenance numeric check (contenance > 0 and contenance <= 5000),
  longueur numeric check (longueur > 0 and longueur <= 50),
  photo text,
  created_at timestamptz not null default now(),
  check ((type = 'couvert' and longueur is not null) or (type <> 'couvert' and diametre is not null))
);
alter table public.vaisselle enable row level security;
create policy "vaisselle : la sienne" on public.vaisselle for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index vaisselle_user on public.vaisselle (user_id);

-- Chaque scan enregistré : ce que l'IA a dit, ce que le joueur a corrigé (apprentissage de l'app, et entraînement éventuel)
create table public.meal_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  meal_id uuid references public.meals(id) on delete set null,
  photos text[] not null default '{}',
  moteur text,
  place text,
  vaisselle jsonb not null default '[]',
  plat text,
  prediction jsonb not null,
  corrige jsonb not null,
  huile text,
  pese boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.meal_scans enable row level security;
create policy "scans : les siens" on public.meal_scans for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index meal_scans_user on public.meal_scans (user_id, created_at desc);

-- Photos privées : chacun son dossier
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('repas', 'repas', false, 3145728, array['image/jpeg']);
create policy "repas : lire les siennes" on storage.objects for select to authenticated using (bucket_id = 'repas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "repas : ajouter les siennes" on storage.objects for insert to authenticated with check (bucket_id = 'repas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "repas : supprimer les siennes" on storage.objects for delete to authenticated using (bucket_id = 'repas' and (storage.foldername(name))[1] = (select auth.uid())::text);
