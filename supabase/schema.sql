-- À coller dans Supabase : menu « SQL Editor » → « New query » → coller → « Run ».
-- On peut le relancer sans risque après une mise à jour : rien n'est effacé.
-- Crée le stockage des données de chaque joueur, des collections de cartes et le stock partagé des vitraux numérotés.

-- 1. Les données de chaque joueur (profil, notes), une ligne par compte. Les cartes sont à part (point 4).
create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;

-- chacun ne peut lire et modifier que ses propres données
drop policy if exists "lire ses donnees" on public.user_data;
create policy "lire ses donnees" on public.user_data
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "creer ses donnees" on public.user_data;
create policy "creer ses donnees" on public.user_data
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "modifier ses donnees" on public.user_data;
create policy "modifier ses donnees" on public.user_data
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 2. Le stock des vitraux numérotés, partagé entre tous les joueurs
create table if not exists public.vitrail_stock (
  id int primary key default 1 check (id = 1),
  total int not null,
  given int not null default 0 check (given >= 0 and given <= total)
);

insert into public.vitrail_stock (id, total, given) values (1, 300, 0) on conflict (id) do nothing;

alter table public.vitrail_stock enable row level security;

-- tout le monde peut voir combien il en reste ; personne ne peut le modifier directement
drop policy if exists "voir le stock" on public.vitrail_stock;
create policy "voir le stock" on public.vitrail_stock for select to anon, authenticated using (true);

-- 3. Réserver un vitrail : renvoie son numéro (1, 2, 3…) ou null s'il n'en reste plus.
--    Le compteur est modifié en une seule opération, donc deux joueurs ne peuvent pas avoir le même numéro.
create or replace function public.claim_vitrail()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if auth.uid() is null then
    return null;
  end if;
  update public.vitrail_stock set given = given + 1 where id = 1 and given < total returning given into n;
  return n;
end;
$$;

-- Seul le serveur du site (clé service_role) peut réserver un vitrail, au moment où il ouvre un booster.
-- Avant, n'importe quel joueur connecté pouvait l'appeler à la chaîne et vider le stock.
revoke all on function public.claim_vitrail() from public, anon, authenticated;
grant execute on function public.claim_vitrail() to service_role;

-- 4. Les collections de cartes, une ligne par compte.
--    Chaque joueur peut LIRE sa collection, mais personne ne peut l'écrire depuis son navigateur (ni avec Postman) :
--    seul le serveur du site la modifie, après avoir vérifié les règles (recharge des boosters, atelier…).
create table if not exists public.user_cards (
  user_id uuid primary key references auth.users (id) on delete cascade,
  collection jsonb not null default '{}'::jsonb,
  -- augmente à chaque modification : deux demandes envoyées en même temps ne peuvent pas passer toutes les deux
  version int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.user_cards enable row level security;

drop policy if exists "lire ses cartes" on public.user_cards;
create policy "lire ses cartes" on public.user_cards
  for select to authenticated using ((select auth.uid()) = user_id);

-- aucune règle d'écriture pour les joueurs, et on retire aussi les droits par sécurité
revoke insert, update, delete, truncate on public.user_cards from anon, authenticated;

-- 5. La collection ne peut plus être enregistrée dans user_data par le navigateur : elle est retirée automatiquement.
create or replace function public.strip_collection()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.data := new.data - 'collection';
  return new;
end;
$$;

-- reprise des collections déjà enregistrées (une seule fois : celles déjà reprises ne sont pas écrasées)
insert into public.user_cards (user_id, collection)
select user_id, data -> 'collection' from public.user_data where data ? 'collection'
on conflict (user_id) do nothing;

drop trigger if exists strip_collection on public.user_data;
create trigger strip_collection before insert or update on public.user_data
  for each row execute function public.strip_collection();

update public.user_data set data = data - 'collection' where data ? 'collection';

-- 6. Le classement des collectionneurs.
--    a) Le nom d'utilisateur de chaque joueur (unique, sans tenir compte des majuscules). Chacun choisit et modifie le sien.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (char_length(username) between 3 and 20 and username ~ '^[[:alnum:]_.-]+$'),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_username_unique on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "lire son profil" on public.profiles;
create policy "lire son profil" on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "creer son profil" on public.profiles;
create policy "creer son profil" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "modifier son profil" on public.profiles;
create policy "modifier son profil" on public.profiles
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

--    b) Les points d'une collection (mêmes règles que src/lib/score.ts) :
--       Commune 1, Rare 3, Épique 10, Légendaire 25, Mythique 100 par carte différente (les doublons ne comptent pas),
--       x2 en finition argent, x3 en or, et 150 points par vitrail numéroté.
create or replace function public.collection_score(c jsonb)
returns int
language sql
immutable
set search_path = public
as $$
  select (
    coalesce((
      select sum(
        case e.value -> 'card' ->> 'rarity'
          when 'commune' then 1 when 'rare' then 3 when 'epique' then 10
          when 'legendaire' then 25 when 'mythique' then 100 else 0 end
        * case e.value ->> 'finish' when 'or' then 3 when 'argent' then 2 else 1 end
      )
      from jsonb_each(case when jsonb_typeof(c -> 'cards') = 'object' then c -> 'cards' else '{}'::jsonb end) e
      where coalesce((e.value ->> 'count')::numeric, 0) - coalesce((e.value ->> 'used')::numeric, 0) >= 1
    ), 0)
    + 150 * case when jsonb_typeof(c -> 'vitraux') = 'array' then jsonb_array_length(c -> 'vitraux') else 0 end
  )::int
$$;

--    c) Les points sont recalculés par la base à chaque changement de collection : personne ne peut les choisir.
alter table public.user_cards add column if not exists score int not null default 0;

create or replace function public.set_card_score()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.score := public.collection_score(new.collection);
  return new;
end;
$$;

drop trigger if exists set_card_score on public.user_cards;
create trigger set_card_score before insert or update on public.user_cards
  for each row execute function public.set_card_score();

-- calcul des points des collections déjà enregistrées
update public.user_cards set score = public.collection_score(collection) where score <> public.collection_score(collection);

create index if not exists user_cards_score on public.user_cards (score desc);

--    d) Le classement public : seulement le nom et les points (jamais l'e-mail ni le détail des cartes).
--       Seuls les joueurs qui ont choisi un nom et qui ont au moins 1 point apparaissent.
create or replace function public.leaderboard(lim int default 100)
returns table (rank bigint, username text, score int)
language sql
stable
security definer
set search_path = public
as $$
  select rank() over (order by c.score desc), p.username, c.score
  from public.user_cards c
  join public.profiles p on p.user_id = c.user_id
  where c.score > 0
  order by c.score desc, lower(p.username)
  limit least(greatest(coalesce(lim, 100), 1), 200)
$$;

revoke all on function public.leaderboard(int) from public;
grant execute on function public.leaderboard(int) to anon, authenticated;

--    e) Ta place à toi, même si tu n'es pas dans le haut du classement.
create or replace function public.my_rank()
returns table (rank bigint, username text, score int)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when p.username is null or coalesce(c.score, 0) = 0 then null else (
      select count(*) + 1
      from public.user_cards c2
      join public.profiles p2 on p2.user_id = c2.user_id
      where c2.score > coalesce(c.score, 0)
    ) end,
    p.username,
    coalesce(c.score, 0)
  from (select (select auth.uid()) as uid) me
  left join public.user_cards c on c.user_id = me.uid
  left join public.profiles p on p.user_id = me.uid
  where me.uid is not null
$$;

revoke all on function public.my_rank() from public;
grant execute on function public.my_rank() to authenticated;

-- 7. Les avis des joueurs sur la résolution et les FPS d'un jeu, par plateforme.
--    Un avis par joueur, par jeu et par plateforme. Chacun ne voit et ne modifie que les siens ;
--    tout le monde voit seulement le résumé (nombre d'avis, résolution et FPS les plus cités), jamais qui a voté.
create table if not exists public.perf_reports (
  user_id uuid not null references auth.users (id) on delete cascade,
  game_id int not null,
  platform text not null check (platform in ('switch', 'switch-2', 'pc', 'ps5', 'ps4', 'xbox', 'xbox-one', 'mobile')),
  resolution text not null check (resolution in ('720p', '900p', '1080p', '1440p', '4k')),
  fps int not null check (fps in (30, 40, 60, 120)),
  stable boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id, platform)
);

create index if not exists perf_reports_game on public.perf_reports (game_id);

alter table public.perf_reports enable row level security;

drop policy if exists "lire ses avis perf" on public.perf_reports;
create policy "lire ses avis perf" on public.perf_reports
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "creer ses avis perf" on public.perf_reports;
create policy "creer ses avis perf" on public.perf_reports
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "modifier ses avis perf" on public.perf_reports;
create policy "modifier ses avis perf" on public.perf_reports
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "effacer ses avis perf" on public.perf_reports;
create policy "effacer ses avis perf" on public.perf_reports
  for delete to authenticated using ((select auth.uid()) = user_id);

--    Le résumé public d'un jeu : pour chaque plateforme, le nombre d'avis, la résolution et les FPS les plus cités,
--    et la part des joueurs qui trouvent le jeu fluide.
create or replace function public.perf_summary(gid int)
returns table (platform text, votes int, resolution text, fps int, stable_pct int)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.platform,
    count(*)::int,
    mode() within group (order by r.resolution),
    mode() within group (order by r.fps),
    round(100.0 * count(*) filter (where r.stable) / count(*))::int
  from public.perf_reports r
  where r.game_id = gid
  group by r.platform
$$;

revoke all on function public.perf_summary(int) from public;
grant execute on function public.perf_summary(int) to anon, authenticated;

-- 8. Les échanges de cartes entre joueurs.
--    Un joueur propose « je te donne ces cartes contre celles-là » ; l'autre accepte ou refuse, celui qui propose peut annuler.
--    Personne ne peut écrire ici depuis son navigateur : c'est le serveur du site qui vérifie et enregistre tout.
create table if not exists public.card_trades (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users (id) on delete cascade,
  to_user uuid not null references auth.users (id) on delete cascade,
  -- les cartes données et demandées : [{ "id": 123, "n": 1, "card": {…} }]
  give jsonb not null,
  want jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'refused', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (from_user <> to_user)
);

create index if not exists card_trades_to on public.card_trades (to_user, status, created_at desc);
create index if not exists card_trades_from on public.card_trades (from_user, status, created_at desc);

alter table public.card_trades enable row level security;

-- chacun ne voit que les échanges où il est l'un des deux joueurs
drop policy if exists "voir ses echanges" on public.card_trades;
create policy "voir ses echanges" on public.card_trades
  for select to authenticated using ((select auth.uid()) in (from_user, to_user));

revoke insert, update, delete, truncate on public.card_trades from anon, authenticated;

--    Accepter un échange : les deux collections et l'offre sont modifiées EN UNE SEULE FOIS.
--    Si l'offre n'est plus en attente, ou si l'une des deux collections a changé entre-temps (booster, atelier,
--    autre échange…), rien n'est modifié : le serveur recommence avec les cartes à jour, ou refuse.
--    Résultat : 'ok', 'closed' (offre déjà traitée) ou 'stale' (une collection a changé).
create or replace function public.apply_trade(
  trade uuid,
  from_id uuid, from_version int, from_coll jsonb,
  to_id uuid, to_version int, to_coll jsonb
)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  -- verrouille les deux collections toujours dans le même ordre (évite que deux échanges se bloquent)
  perform 1 from public.user_cards where user_id in (from_id, to_id) order by user_id for update;

  begin
    update public.card_trades set status = 'accepted', resolved_at = now()
      where id = trade and status = 'pending' and from_user = from_id and to_user = to_id;
    if not found then
      return 'closed';
    end if;

    update public.user_cards set collection = from_coll, version = version + 1, updated_at = now()
      where user_id = from_id and version = from_version;
    if not found then
      raise exception 'stale' using errcode = 'P0001';
    end if;

    update public.user_cards set collection = to_coll, version = version + 1, updated_at = now()
      where user_id = to_id and version = to_version;
    if not found then
      raise exception 'stale' using errcode = 'P0001';
    end if;
  exception when sqlstate 'P0001' then
    -- tout ce qui a été modifié dans ce bloc est annulé
    return 'stale';
  end;
  return 'ok';
end;
$$;

-- seul le serveur du site (clé service_role) peut faire un échange
revoke all on function public.apply_trade(uuid, uuid, int, jsonb, uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.apply_trade(uuid, uuid, int, jsonb, uuid, int, jsonb) to service_role;

-- 9. Les codes promo (facultatif : le code « Bienvenue » marche même sans cette table).
--    Pour ajouter un code : Table Editor > promo_codes > Insert row (code, packs = boosters offerts, coins = pièces offertes).
--    Majuscules, espaces et accents ne comptent pas (« Noël 2026 » = « NOEL2026 »). Chaque compte ne peut l'utiliser qu'une fois.
--    active = false pour le désactiver, expires_at pour lui donner une date de fin.
create table if not exists public.promo_codes (
  code text primary key,
  packs int not null default 0 check (packs >= 0 and packs <= 20),
  coins int not null default 0 check (coins >= 0 and coins <= 10000),
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- personne ne peut lire la liste des codes depuis son navigateur : seul le serveur du site la consulte
alter table public.promo_codes enable row level security;
revoke all on public.promo_codes from anon, authenticated;

insert into public.promo_codes (code, packs, coins) values ('BIENVENUE', 1, 100) on conflict (code) do nothing;

-- 10. Les saisons du classement : chaque mois (heure de Paris), un classement repart de zéro.
--     Les points de saison = les points de collection gagnés depuis le début du mois (les albums ne sont jamais touchés).
--     Les 3 premiers de chaque saison gagnent un trophée et des boosters (donnés par le serveur du site).
--     a) La saison en cours, par exemple « 2026-12 ».
create or replace function public.current_season()
returns text
language sql
stable
set search_path = public
as $$
  select to_char(now() at time zone 'Europe/Paris', 'YYYY-MM')
$$;

--    b) Les points de chaque joueur pour chaque saison. Personne ne peut écrire ici : c'est la base qui les tient à jour.
create table if not exists public.season_scores (
  season text not null check (season ~ '^[0-9]{4}-[0-9]{2}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- les points de collection du joueur au début de sa saison
  start_score int not null,
  -- les points gagnés depuis (peut être négatif si on a donné des cartes en échange)
  points int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (season, user_id)
);

create index if not exists season_scores_rank on public.season_scores (season, points desc);

alter table public.season_scores enable row level security;
revoke all on public.season_scores from anon, authenticated;

--    c) À chaque changement des points d'une collection, la saison en cours est mise à jour.
--       La première fois du mois, on note les points d'avant le changement : c'est le point de départ de la saison.
create or replace function public.track_season_score()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  before_score int := case when tg_op = 'UPDATE' then old.score else 0 end;
begin
  if new.score = before_score then
    return null;
  end if;
  insert into public.season_scores (season, user_id, start_score, points)
  values (public.current_season(), new.user_id, before_score, new.score - before_score)
  on conflict (season, user_id) do update
    set points = new.score - public.season_scores.start_score, updated_at = now();
  return null;
end;
$$;

drop trigger if exists track_season_score on public.user_cards;
create trigger track_season_score after insert or update on public.user_cards
  for each row execute function public.track_season_score();

--    d) Le classement d'une saison (la saison en cours si on n'en donne pas) : seulement le nom et les points.
create or replace function public.season_leaderboard(s text default null, lim int default 100)
returns table (rank bigint, username text, score int)
language sql
stable
security definer
set search_path = public
as $$
  select rank() over (order by ss.points desc), p.username, ss.points
  from public.season_scores ss
  join public.profiles p on p.user_id = ss.user_id
  where ss.season = coalesce(s, public.current_season()) and ss.points > 0
  order by ss.points desc, lower(p.username)
  limit least(greatest(coalesce(lim, 100), 1), 200)
$$;

revoke all on function public.season_leaderboard(text, int) from public;
grant execute on function public.season_leaderboard(text, int) to anon, authenticated;

--    e) Ta place dans la saison en cours.
create or replace function public.my_season_rank()
returns table (rank bigint, username text, score int)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when p.username is null or coalesce(ss.points, 0) <= 0 then null else (
      select count(*) + 1
      from public.season_scores s2
      join public.profiles p2 on p2.user_id = s2.user_id
      where s2.season = public.current_season() and s2.points > coalesce(ss.points, 0)
    ) end,
    p.username,
    greatest(coalesce(ss.points, 0), 0)
  from (select (select auth.uid()) as uid) me
  left join public.season_scores ss on ss.user_id = me.uid and ss.season = public.current_season()
  left join public.profiles p on p.user_id = me.uid
  where me.uid is not null
$$;

revoke all on function public.my_season_rank() from public;
grant execute on function public.my_season_rank() to authenticated;

--    f) Les podiums des saisons terminées (les 3 premiers de chacune) : les trophées affichés dans le classement.
create or replace function public.season_podiums()
returns table (season text, rank bigint, username text, score int)
language sql
stable
security definer
set search_path = public
as $$
  select r.season, r.rank, r.username, r.points
  from (
    select ss.season, rank() over (partition by ss.season order by ss.points desc) as rank, p.username, ss.points
    from public.season_scores ss
    join public.profiles p on p.user_id = ss.user_id
    where ss.season < public.current_season() and ss.points > 0
  ) r
  where r.rank <= 3
  order by r.season desc, r.rank, lower(r.username)
  limit 300
$$;

revoke all on function public.season_podiums() from public;
grant execute on function public.season_podiums() to anon, authenticated;

--    g) Les saisons terminées où un joueur a fini dans les 3 premiers. Seul le serveur du site s'en sert,
--       pour donner les boosters (une seule fois par saison, c'est noté dans la collection).
create or replace function public.season_wins(uid uuid)
returns table (season text, rank bigint)
language sql
stable
security definer
set search_path = public
as $$
  select r.season, r.rank
  from (
    select ss.season, ss.user_id, rank() over (partition by ss.season order by ss.points desc) as rank
    from public.season_scores ss
    join public.profiles p on p.user_id = ss.user_id
    where ss.season < public.current_season() and ss.points > 0
  ) r
  where r.user_id = uid and r.rank <= 3
$$;

revoke all on function public.season_wins(uuid) from public, anon, authenticated;
grant execute on function public.season_wins(uuid) to service_role;
