-- ============================================================
-- College Premier League - 07_multi_tournament_and_logos.sql
-- Safe, idempotent migration to enable:
--   1. Multiple independent tournaments (create, switch, delete)
--   2. Custom team logos (upload or URL) & any team count (e.g. 6)
--   3. Per-tournament teams, players, purses, bids, and live state
--   4. Per-tournament owner team assignments
-- Run this ONCE in Supabase SQL Editor.
-- ============================================================

-- 1. Tournaments table
CREATE TABLE IF NOT EXISTS public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  currency_label text NOT NULL DEFAULT 'Pts',
  default_budget integer NOT NULL DEFAULT 100000 CHECK (default_budget > 0),
  min_squad_size integer NOT NULL DEFAULT 11 CHECK (min_squad_size >= 1),
  max_squad_size integer NOT NULL DEFAULT 15 CHECK (max_squad_size >= min_squad_size),
  default_base_price integer NOT NULL DEFAULT 100 CHECK (default_base_price > 0),
  increment_threshold integer NOT NULL DEFAULT 500 CHECK (increment_threshold > 0),
  increment_low integer NOT NULL DEFAULT 50 CHECK (increment_low > 0),
  increment_high integer NOT NULL DEFAULT 100 CHECK (increment_high > 0),
  initial_timer_seconds integer NOT NULL DEFAULT 30 CHECK (initial_timer_seconds >= 5),
  bid_reset_seconds integer NOT NULL DEFAULT 15 CHECK (bid_reset_seconds >= 3),
  allow_owner_bidding boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournaments_single_active
  ON public.tournaments (is_active)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_tournaments_updated ON public.tournaments;
CREATE TRIGGER trg_tournaments_updated
BEFORE UPDATE ON public.tournaments
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Migrate existing single tournament from auction_settings (if tournaments table is empty)
INSERT INTO public.tournaments (
  name, currency_label, default_budget, min_squad_size, max_squad_size,
  default_base_price, increment_threshold, increment_low, increment_high,
  initial_timer_seconds, bid_reset_seconds, allow_owner_bidding, is_active
)
SELECT
  COALESCE(s.tournament_name, 'College Premier League'),
  COALESCE(s.currency_label, 'Pts'),
  COALESCE(s.default_budget, 100000),
  COALESCE(s.min_squad_size, 11),
  COALESCE(s.max_squad_size, 15),
  COALESCE(s.default_base_price, 100),
  COALESCE(s.increment_threshold, 500),
  COALESCE(s.increment_low, 50),
  COALESCE(s.increment_high, 100),
  COALESCE(s.initial_timer_seconds, 30),
  COALESCE(s.bid_reset_seconds, 15),
  COALESCE(s.allow_owner_bidding, true),
  true
FROM public.auction_settings s
WHERE s.id = 1
  AND NOT EXISTS (SELECT 1 FROM public.tournaments);

-- Fallback if auction_settings was also empty
INSERT INTO public.tournaments (name, is_active)
SELECT 'College Premier League', true
WHERE NOT EXISTS (SELECT 1 FROM public.tournaments);

-- Ensure at least one tournament is active
DO $$
DECLARE
  v_first_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tournaments WHERE is_active = true) THEN
    SELECT id INTO v_first_id FROM public.tournaments ORDER BY created_at ASC LIMIT 1;
    IF v_first_id IS NOT NULL THEN
      UPDATE public.tournaments SET is_active = true WHERE id = v_first_id;
    END IF;
  END IF;
END $$;

-- 2. Teams: add logo_url and tournament_id
ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE;

UPDATE public.teams
SET tournament_id = (SELECT id FROM public.tournaments WHERE is_active = true ORDER BY created_at ASC LIMIT 1)
WHERE tournament_id IS NULL;

ALTER TABLE public.teams
  ALTER COLUMN tournament_id SET NOT NULL;

ALTER TABLE public.teams DROP CONSTRAINT IF EXISTS teams_name_key;
ALTER TABLE public.teams DROP CONSTRAINT IF EXISTS teams_short_code_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_tournament_name
  ON public.teams (tournament_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_tournament_code
  ON public.teams (tournament_id, upper(short_code));
CREATE INDEX IF NOT EXISTS idx_teams_tournament_order
  ON public.teams (tournament_id, display_order);

-- 3. Players: add tournament_id
ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE;

UPDATE public.players
SET tournament_id = (SELECT id FROM public.tournaments WHERE is_active = true ORDER BY created_at ASC LIMIT 1)
WHERE tournament_id IS NULL;

ALTER TABLE public.players
  ALTER COLUMN tournament_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_players_tournament
  ON public.players (tournament_id, approval_status, auction_status);

-- 4. Auction State: support one row per tournament
ALTER TABLE public.auction_state DROP CONSTRAINT IF EXISTS auction_state_id_check;

CREATE SEQUENCE IF NOT EXISTS public.auction_state_id_seq;
ALTER TABLE public.auction_state
  ALTER COLUMN id SET DEFAULT nextval('public.auction_state_id_seq');
SELECT setval('public.auction_state_id_seq', GREATEST(1, COALESCE((SELECT MAX(id) FROM public.auction_state), 1)));

ALTER TABLE public.auction_state
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE;

UPDATE public.auction_state
SET tournament_id = (SELECT id FROM public.tournaments WHERE is_active = true ORDER BY created_at ASC LIMIT 1)
WHERE tournament_id IS NULL;

-- Ensure every tournament has an auction_state row
INSERT INTO public.auction_state (tournament_id, status, current_bid, paused_remaining_ms, round_number)
SELECT t.id, 'idle', 0, 0, 0
FROM public.tournaments t
WHERE NOT EXISTS (
  SELECT 1 FROM public.auction_state s WHERE s.tournament_id = t.id
);

ALTER TABLE public.auction_state
  ALTER COLUMN tournament_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_auction_state_tournament
  ON public.auction_state (tournament_id);

-- 5. Bids & Auction Logs: add tournament_id
ALTER TABLE public.bids
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE;

UPDATE public.bids b
SET tournament_id = COALESCE(
  (SELECT p.tournament_id FROM public.players p WHERE p.id = b.player_id),
  (SELECT id FROM public.tournaments WHERE is_active = true ORDER BY created_at ASC LIMIT 1)
)
WHERE b.tournament_id IS NULL;

ALTER TABLE public.bids
  ALTER COLUMN tournament_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bids_tournament_round
  ON public.bids (tournament_id, player_id, round_number, created_at DESC);

ALTER TABLE public.auction_logs
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE;

UPDATE public.auction_logs l
SET tournament_id = COALESCE(
  (SELECT p.tournament_id FROM public.players p WHERE p.id = l.player_id),
  (SELECT id FROM public.tournaments WHERE is_active = true ORDER BY created_at ASC LIMIT 1)
)
WHERE l.tournament_id IS NULL;

ALTER TABLE public.auction_logs
  ALTER COLUMN tournament_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_auction_logs_tournament_created
  ON public.auction_logs (tournament_id, created_at DESC);

-- 6. Per-tournament Team Owners table
CREATE TABLE IF NOT EXISTS public.team_owners (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tournament_id)
);

INSERT INTO public.team_owners (user_id, tournament_id, team_id)
SELECT p.id, t.tournament_id, p.team_id
FROM public.profiles p
JOIN public.teams t ON t.id = p.team_id
WHERE p.team_id IS NOT NULL
ON CONFLICT (user_id, tournament_id) DO UPDATE SET team_id = EXCLUDED.team_id;

-- 7. Grants & RLS for new tables + Storage for team logos
GRANT SELECT ON public.tournaments TO anon, authenticated;
GRANT SELECT ON public.team_owners TO authenticated;

ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_owners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tournaments_select_all" ON public.tournaments;
CREATE POLICY "tournaments_select_all"
ON public.tournaments FOR SELECT
TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "team_owners_select_own_or_admin" ON public.team_owners;
CREATE POLICY "team_owners_select_own_or_admin"
ON public.team_owners FOR SELECT
TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "team_logos_admin_insert" ON storage.objects;
CREATE POLICY "team_logos_admin_insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'player-photos'
  AND (storage.foldername(name))[1] = 'team-logos'
  AND public.is_admin()
);

-- Enable Realtime on new tables
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.tournaments; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.team_owners; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_logs; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 8. Helper functions
CREATE OR REPLACE FUNCTION public.resolve_tournament_id(p_tournament_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    p_tournament_id,
    (SELECT id FROM public.tournaments WHERE is_active = true ORDER BY created_at ASC LIMIT 1),
    (SELECT id FROM public.tournaments ORDER BY created_at ASC LIMIT 1)
  );
$$;

DROP FUNCTION IF EXISTS public.my_team_id();
DROP FUNCTION IF EXISTS public.my_team_id(uuid);
CREATE OR REPLACE FUNCTION public.my_team_id(p_tournament_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH tid AS (
    SELECT public.resolve_tournament_id(p_tournament_id) AS id
  )
  SELECT COALESCE(
    (
      SELECT o.team_id
      FROM public.team_owners o, tid
      WHERE o.user_id = auth.uid() AND o.tournament_id = tid.id
      LIMIT 1
    ),
    (
      SELECT p.team_id
      FROM public.profiles p
      JOIN public.teams t ON t.id = p.team_id
      JOIN tid ON t.tournament_id = tid.id
      WHERE p.id = auth.uid()
      LIMIT 1
    )
  );
$$;

REVOKE ALL ON FUNCTION public.resolve_tournament_id(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_tournament_id(uuid) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.my_team_id(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_team_id(uuid) TO authenticated;

-- 9. Tournament Management RPCs
CREATE OR REPLACE FUNCTION public.admin_create_tournament(
  p_name text,
  p_currency_label text DEFAULT 'Pts',
  p_default_budget integer DEFAULT 100000,
  p_min_squad_size integer DEFAULT 11,
  p_max_squad_size integer DEFAULT 15,
  p_default_base_price integer DEFAULT 100,
  p_increment_threshold integer DEFAULT 500,
  p_increment_low integer DEFAULT 50,
  p_increment_high integer DEFAULT 100,
  p_initial_timer_seconds integer DEFAULT 30,
  p_bid_reset_seconds integer DEFAULT 15,
  p_allow_owner_bidding boolean DEFAULT true,
  p_activate boolean DEFAULT true,
  p_starter_teams integer DEFAULT 6
)
RETURNS public.tournaments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_t public.tournaments;
  v_i integer;
  v_colors text[] := ARRAY['#B4F000', '#FF2E7E', '#F5C400', '#00E5A3', '#FF6B00', '#A855F7', '#EC4899', '#38BDF8'];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF length(trim(COALESCE(p_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Please enter a tournament name.';
  END IF;
  IF p_max_squad_size < p_min_squad_size THEN
    RAISE EXCEPTION 'Maximum squad size must be at least minimum squad size.';
  END IF;

  IF p_activate THEN
    UPDATE public.tournaments SET is_active = false WHERE is_active = true;
  END IF;

  INSERT INTO public.tournaments (
    name, currency_label, default_budget, min_squad_size, max_squad_size,
    default_base_price, increment_threshold, increment_low, increment_high,
    initial_timer_seconds, bid_reset_seconds, allow_owner_bidding, is_active
  )
  VALUES (
    trim(p_name),
    COALESCE(NULLIF(trim(p_currency_label), ''), 'Pts'),
    GREATEST(100, COALESCE(p_default_budget, 100000)),
    GREATEST(1, COALESCE(p_min_squad_size, 11)),
    GREATEST(1, COALESCE(p_max_squad_size, 15)),
    GREATEST(1, COALESCE(p_default_base_price, 100)),
    GREATEST(1, COALESCE(p_increment_threshold, 500)),
    GREATEST(1, COALESCE(p_increment_low, 50)),
    GREATEST(1, COALESCE(p_increment_high, 100)),
    GREATEST(5, COALESCE(p_initial_timer_seconds, 30)),
    GREATEST(3, COALESCE(p_bid_reset_seconds, 15)),
    COALESCE(p_allow_owner_bidding, true),
    COALESCE(p_activate, true)
  )
  RETURNING * INTO v_t;

  INSERT INTO public.auction_state (tournament_id, status, current_bid, paused_remaining_ms, round_number)
  VALUES (v_t.id, 'idle', 0, 0, 0);

  IF COALESCE(p_starter_teams, 0) > 0 THEN
    FOR v_i IN 1..LEAST(p_starter_teams, 16) LOOP
      INSERT INTO public.teams (
        tournament_id, name, short_code, color_hex,
        initial_budget, budget_remaining, display_order
      )
      VALUES (
        v_t.id,
        'Team ' || v_i,
        'T' || v_i,
        v_colors[((v_i - 1) % array_length(v_colors, 1)) + 1],
        v_t.default_budget,
        v_t.default_budget,
        v_i
      );
    END LOOP;
  END IF;

  IF p_activate THEN
    UPDATE public.auction_settings
    SET
      tournament_name = v_t.name,
      currency_label = v_t.currency_label,
      default_budget = v_t.default_budget,
      min_squad_size = v_t.min_squad_size,
      max_squad_size = v_t.max_squad_size,
      default_base_price = v_t.default_base_price,
      increment_threshold = v_t.increment_threshold,
      increment_low = v_t.increment_low,
      increment_high = v_t.increment_high,
      initial_timer_seconds = v_t.initial_timer_seconds,
      bid_reset_seconds = v_t.bid_reset_seconds,
      allow_owner_bidding = v_t.allow_owner_bidding
    WHERE id = 1;
  END IF;

  RETURN v_t;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_active_tournament(p_tournament_id uuid)
RETURNS public.tournaments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_t public.tournaments;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tournaments WHERE id = p_tournament_id) THEN
    RAISE EXCEPTION 'Tournament not found.';
  END IF;

  UPDATE public.tournaments SET is_active = false WHERE is_active = true AND id <> p_tournament_id;
  UPDATE public.tournaments SET is_active = true WHERE id = p_tournament_id RETURNING * INTO v_t;

  UPDATE public.auction_settings
  SET
    tournament_name = v_t.name,
    currency_label = v_t.currency_label,
    default_budget = v_t.default_budget,
    min_squad_size = v_t.min_squad_size,
    max_squad_size = v_t.max_squad_size,
    default_base_price = v_t.default_base_price,
    increment_threshold = v_t.increment_threshold,
    increment_low = v_t.increment_low,
    increment_high = v_t.increment_high,
    initial_timer_seconds = v_t.initial_timer_seconds,
    bid_reset_seconds = v_t.bid_reset_seconds,
    allow_owner_bidding = v_t.allow_owner_bidding
  WHERE id = 1;

  RETURN v_t;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_tournament(p_tournament_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_was_active boolean;
  v_next_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT count(*)::int INTO v_count FROM public.tournaments;
  IF v_count <= 1 THEN
    RAISE EXCEPTION 'Cannot delete the only remaining tournament.';
  END IF;

  SELECT is_active INTO v_was_active FROM public.tournaments WHERE id = p_tournament_id;
  IF v_was_active IS NULL THEN
    RAISE EXCEPTION 'Tournament not found.';
  END IF;

  DELETE FROM public.tournaments WHERE id = p_tournament_id;

  IF v_was_active THEN
    SELECT id INTO v_next_id FROM public.tournaments ORDER BY created_at DESC LIMIT 1;
    IF v_next_id IS NOT NULL THEN
      PERFORM public.admin_set_active_tournament(v_next_id);
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_setup_default_teams(
  p_count integer DEFAULT 6,
  p_budget integer DEFAULT 100000,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_existing integer;
  v_i integer;
  v_created integer := 0;
  v_colors text[] := ARRAY['#B4F000', '#FF2E7E', '#F5C400', '#00E5A3', '#FF6B00', '#A855F7', '#EC4899', '#38BDF8'];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT count(*)::int INTO v_existing FROM public.teams WHERE tournament_id = v_tid;

  FOR v_i IN 1..LEAST(GREATEST(COALESCE(p_count, 6), 1), 16) LOOP
    INSERT INTO public.teams (
      tournament_id, name, short_code, color_hex,
      initial_budget, budget_remaining, display_order
    )
    VALUES (
      v_tid,
      'Team ' || (v_existing + v_i),
      'T' || (v_existing + v_i),
      v_colors[((v_existing + v_i - 1) % array_length(v_colors, 1)) + 1],
      GREATEST(100, COALESCE(p_budget, 100000)),
      GREATEST(100, COALESCE(p_budget, 100000)),
      v_existing + v_i
    )
    ON CONFLICT DO NOTHING;
    v_created := v_created + 1;
  END LOOP;

  RETURN v_created;
END;
$$;

-- 10. Updated Core RPCs (drop old signatures to avoid PostgREST overload ambiguity)
DROP FUNCTION IF EXISTS public.register_player(text, text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.register_player(text, text, text, text, text, text, text, text, text, integer, text);
DROP FUNCTION IF EXISTS public.register_player(text, text, text, text, text, text, text, text, text, integer, text, uuid);
CREATE OR REPLACE FUNCTION public.register_player(
  p_full_name text,
  p_department text,
  p_year_of_study text,
  p_phone text DEFAULT '',
  p_role text DEFAULT 'Batsman',
  p_batting_style text DEFAULT '',
  p_bowling_style text DEFAULT '',
  p_photo_url text DEFAULT NULL,
  p_email text DEFAULT '',
  p_skill_rating integer DEFAULT NULL,
  p_legal_bowling_action text DEFAULT 'N/A',
  p_tournament_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_player_id uuid;
  v_base_price integer;
  v_action text;
BEGIN
  IF v_tid IS NULL THEN
    RAISE EXCEPTION 'No active tournament found.';
  END IF;
  IF length(trim(COALESCE(p_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Please enter your full name.';
  END IF;
  IF length(trim(COALESCE(p_department, ''))) < 1 THEN
    RAISE EXCEPTION 'Please enter your department.';
  END IF;
  IF length(trim(COALESCE(p_year_of_study, ''))) < 1 THEN
    RAISE EXCEPTION 'Please enter your year or batch.';
  END IF;
  IF length(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')) < 7
     AND position('@' in COALESCE(p_email, '')) = 0 THEN
    RAISE EXCEPTION 'Please enter a valid phone number or college email.';
  END IF;
  IF p_role NOT IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper') THEN
    RAISE EXCEPTION 'Invalid player role.';
  END IF;

  v_action := CASE
    WHEN p_legal_bowling_action IN ('Yes', 'No', 'N/A') THEN p_legal_bowling_action
    ELSE 'N/A'
  END;

  SELECT default_base_price INTO v_base_price FROM public.tournaments WHERE id = v_tid;
  v_base_price := COALESCE(v_base_price, 100);

  INSERT INTO public.players (
    tournament_id, full_name, department, year_of_study, role,
    batting_style, bowling_style, photo_url,
    skill_rating, legal_bowling_action, is_marquee,
    base_price, approval_status, auction_status
  )
  VALUES (
    v_tid,
    trim(p_full_name),
    trim(p_department),
    trim(p_year_of_study),
    p_role,
    trim(COALESCE(p_batting_style, '')),
    trim(COALESCE(p_bowling_style, '')),
    NULLIF(trim(COALESCE(p_photo_url, '')), ''),
    CASE WHEN p_skill_rating BETWEEN 1 AND 10 THEN p_skill_rating ELSE NULL END,
    v_action,
    false,
    v_base_price,
    'pending',
    'available'
  )
  RETURNING id INTO v_player_id;

  INSERT INTO public.player_contacts (player_id, phone, email)
  VALUES (v_player_id, trim(COALESCE(p_phone, '')), trim(COALESCE(p_email, '')));

  RETURN v_player_id;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_update_settings(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean);
DROP FUNCTION IF EXISTS public.admin_update_settings(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, uuid);
CREATE OR REPLACE FUNCTION public.admin_update_settings(
  p_tournament_name text,
  p_currency_label text,
  p_default_budget integer,
  p_min_squad_size integer,
  p_max_squad_size integer,
  p_default_base_price integer,
  p_increment_threshold integer,
  p_increment_low integer,
  p_increment_high integer,
  p_initial_timer_seconds integer,
  p_bid_reset_seconds integer,
  p_allow_owner_bidding boolean,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS public.tournaments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_row public.tournaments;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF p_max_squad_size < p_min_squad_size THEN
    RAISE EXCEPTION 'Maximum squad size must be at least minimum squad size.';
  END IF;

  UPDATE public.tournaments
  SET
    name = trim(p_tournament_name),
    currency_label = trim(p_currency_label),
    default_budget = p_default_budget,
    min_squad_size = p_min_squad_size,
    max_squad_size = p_max_squad_size,
    default_base_price = p_default_base_price,
    increment_threshold = p_increment_threshold,
    increment_low = p_increment_low,
    increment_high = p_increment_high,
    initial_timer_seconds = p_initial_timer_seconds,
    bid_reset_seconds = p_bid_reset_seconds,
    allow_owner_bidding = p_allow_owner_bidding
  WHERE id = v_tid
  RETURNING * INTO v_row;

  IF v_row.is_active THEN
    UPDATE public.auction_settings
    SET
      tournament_name = v_row.name,
      currency_label = v_row.currency_label,
      default_budget = v_row.default_budget,
      min_squad_size = v_row.min_squad_size,
      max_squad_size = v_row.max_squad_size,
      default_base_price = v_row.default_base_price,
      increment_threshold = v_row.increment_threshold,
      increment_low = v_row.increment_low,
      increment_high = v_row.increment_high,
      initial_timer_seconds = v_row.initial_timer_seconds,
      bid_reset_seconds = v_row.bid_reset_seconds,
      allow_owner_bidding = v_row.allow_owner_bidding
    WHERE id = 1;
  END IF;

  RETURN v_row;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_save_team(uuid, text, text, text, integer, integer, integer);
DROP FUNCTION IF EXISTS public.admin_save_team(uuid, text, text, text, integer, integer, integer, text, uuid);
CREATE OR REPLACE FUNCTION public.admin_save_team(
  p_team_id uuid,
  p_name text,
  p_short_code text,
  p_color_hex text,
  p_initial_budget integer,
  p_budget_remaining integer,
  p_display_order integer,
  p_logo_url text DEFAULT NULL,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS public.teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_team public.teams;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  IF p_team_id IS NULL THEN
    INSERT INTO public.teams (
      tournament_id, name, short_code, color_hex,
      initial_budget, budget_remaining, display_order, logo_url
    )
    VALUES (
      v_tid,
      trim(p_name),
      upper(trim(p_short_code)),
      trim(p_color_hex),
      p_initial_budget,
      COALESCE(p_budget_remaining, p_initial_budget),
      COALESCE(p_display_order, 1),
      NULLIF(trim(COALESCE(p_logo_url, '')), '')
    )
    RETURNING * INTO v_team;
  ELSE
    UPDATE public.teams
    SET
      name = trim(p_name),
      short_code = upper(trim(p_short_code)),
      color_hex = trim(p_color_hex),
      initial_budget = p_initial_budget,
      budget_remaining = p_budget_remaining,
      display_order = COALESCE(p_display_order, display_order),
      logo_url = NULLIF(trim(COALESCE(p_logo_url, '')), '')
    WHERE id = p_team_id
    RETURNING * INTO v_team;
  END IF;

  RETURN v_team;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_apply_budget_to_all(integer);
DROP FUNCTION IF EXISTS public.admin_apply_budget_to_all(integer, uuid);
CREATE OR REPLACE FUNCTION public.admin_apply_budget_to_all(
  p_budget integer,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF p_budget <= 0 THEN
    RAISE EXCEPTION 'Budget must be positive.';
  END IF;

  UPDATE public.teams t
  SET
    initial_budget = p_budget,
    budget_remaining = GREATEST(0, p_budget - COALESCE((
      SELECT SUM(p.sold_price)
      FROM public.players p
      WHERE p.sold_team_id = t.id AND p.auction_status = 'sold'
    ), 0))
  WHERE t.tournament_id = v_tid;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_assign_user_role(text, text, uuid);
DROP FUNCTION IF EXISTS public.admin_assign_user_role(text, text, uuid, uuid);
CREATE OR REPLACE FUNCTION public.admin_assign_user_role(
  p_email text,
  p_role text,
  p_team_id uuid DEFAULT NULL,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
  v_tid uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF p_role NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Role must be admin or owner.';
  END IF;

  IF p_role = 'owner' AND p_team_id IS NOT NULL THEN
    SELECT tournament_id INTO v_tid FROM public.teams WHERE id = p_team_id;
  END IF;
  v_tid := COALESCE(v_tid, public.resolve_tournament_id(p_tournament_id));

  UPDATE public.profiles
  SET
    role = p_role,
    team_id = CASE WHEN p_role = 'owner' THEN p_team_id ELSE NULL END
  WHERE lower(email) = lower(trim(p_email))
  RETURNING * INTO v_profile;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'No user found with email %. Ask them to sign up first.', p_email;
  END IF;

  IF p_role = 'owner' AND p_team_id IS NOT NULL AND v_tid IS NOT NULL THEN
    INSERT INTO public.team_owners (user_id, tournament_id, team_id)
    VALUES (v_profile.id, v_tid, p_team_id)
    ON CONFLICT (user_id, tournament_id) DO UPDATE SET team_id = EXCLUDED.team_id;
  ELSIF p_role = 'admin' THEN
    DELETE FROM public.team_owners WHERE user_id = v_profile.id;
  ELSIF p_role = 'owner' AND p_team_id IS NULL AND v_tid IS NOT NULL THEN
    DELETE FROM public.team_owners WHERE user_id = v_profile.id AND tournament_id = v_tid;
  END IF;

  RETURN v_profile;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text);
DROP FUNCTION IF EXISTS public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text, text, integer, text, boolean);
DROP FUNCTION IF EXISTS public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text, text, integer, text, boolean, uuid);
CREATE OR REPLACE FUNCTION public.admin_save_player(
  p_player_id uuid,
  p_full_name text,
  p_department text,
  p_year_of_study text,
  p_role text,
  p_batting_style text,
  p_bowling_style text,
  p_base_price integer,
  p_approval_status text,
  p_phone text DEFAULT NULL,
  p_photo_url text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_skill_rating integer DEFAULT NULL,
  p_legal_bowling_action text DEFAULT 'N/A',
  p_is_marquee boolean DEFAULT false,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS public.players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_player public.players;
  v_action text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  v_action := CASE
    WHEN p_legal_bowling_action IN ('Yes', 'No', 'N/A') THEN p_legal_bowling_action
    ELSE 'N/A'
  END;

  IF p_player_id IS NULL THEN
    INSERT INTO public.players (
      tournament_id, full_name, department, year_of_study, role,
      batting_style, bowling_style, base_price,
      approval_status, auction_status, photo_url,
      skill_rating, legal_bowling_action, is_marquee
    )
    VALUES (
      v_tid,
      trim(p_full_name), trim(COALESCE(p_department, '')), trim(COALESCE(p_year_of_study, '')),
      p_role, trim(COALESCE(p_batting_style, '')), trim(COALESCE(p_bowling_style, '')),
      COALESCE(p_base_price, 100), COALESCE(p_approval_status, 'approved'), 'available',
      NULLIF(trim(COALESCE(p_photo_url, '')), ''),
      CASE WHEN p_skill_rating BETWEEN 1 AND 10 THEN p_skill_rating ELSE NULL END,
      v_action,
      COALESCE(p_is_marquee, false)
    )
    RETURNING * INTO v_player;
  ELSE
    UPDATE public.players
    SET
      full_name = trim(p_full_name),
      department = trim(COALESCE(p_department, '')),
      year_of_study = trim(COALESCE(p_year_of_study, '')),
      role = p_role,
      batting_style = trim(COALESCE(p_batting_style, '')),
      bowling_style = trim(COALESCE(p_bowling_style, '')),
      base_price = COALESCE(p_base_price, base_price),
      approval_status = COALESCE(p_approval_status, approval_status),
      photo_url = COALESCE(NULLIF(trim(COALESCE(p_photo_url, '')), ''), photo_url),
      skill_rating = CASE WHEN p_skill_rating BETWEEN 1 AND 10 THEN p_skill_rating ELSE NULL END,
      legal_bowling_action = v_action,
      is_marquee = COALESCE(p_is_marquee, false)
    WHERE id = p_player_id
    RETURNING * INTO v_player;
  END IF;

  IF NULLIF(trim(COALESCE(p_phone, '')), '') IS NOT NULL
     OR NULLIF(trim(COALESCE(p_email, '')), '') IS NOT NULL THEN
    INSERT INTO public.player_contacts (player_id, phone, email)
    VALUES (
      v_player.id,
      trim(COALESCE(p_phone, '')),
      trim(COALESCE(p_email, ''))
    )
    ON CONFLICT (player_id) DO UPDATE SET
      phone = CASE WHEN NULLIF(EXCLUDED.phone, '') IS NOT NULL THEN EXCLUDED.phone ELSE public.player_contacts.phone END,
      email = CASE WHEN NULLIF(EXCLUDED.email, '') IS NOT NULL THEN EXCLUDED.email ELSE public.player_contacts.email END;
  END IF;

  RETURN v_player;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_delete_player(uuid);
CREATE OR REPLACE FUNCTION public.admin_delete_player(p_player_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state
  FROM public.auction_state
  WHERE current_player_id = p_player_id
  FOR UPDATE;

  IF v_state.current_player_id = p_player_id THEN
    RAISE EXCEPTION 'Cannot delete the player currently on the auction block.';
  END IF;

  DELETE FROM public.players WHERE id = p_player_id;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_import_players(jsonb);
DROP FUNCTION IF EXISTS public.admin_import_players(jsonb, uuid);
CREATE OR REPLACE FUNCTION public.admin_import_players(
  p_players jsonb,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_item jsonb;
  v_count integer := 0;
  v_default_base integer;
  v_new_id uuid;
  v_role text;
  v_action text;
  v_rating integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT default_base_price INTO v_default_base FROM public.tournaments WHERE id = v_tid;
  v_default_base := COALESCE(v_default_base, 100);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_players)
  LOOP
    v_role := COALESCE(v_item->>'role', 'Batsman');
    IF v_role NOT IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper') THEN
      v_role := 'Batsman';
    END IF;

    v_action := COALESCE(v_item->>'legal_bowling_action', 'N/A');
    IF v_action NOT IN ('Yes', 'No', 'N/A') THEN
      v_action := 'N/A';
    END IF;

    v_rating := NULLIF(COALESCE(v_item->>'skill_rating', ''), '')::integer;
    IF v_rating IS NOT NULL AND (v_rating < 1 OR v_rating > 10) THEN
      v_rating := NULL;
    END IF;

    INSERT INTO public.players (
      tournament_id, full_name, department, year_of_study, role,
      batting_style, bowling_style, base_price,
      skill_rating, legal_bowling_action, is_marquee,
      approval_status, auction_status
    )
    VALUES (
      v_tid,
      trim(v_item->>'full_name'),
      trim(COALESCE(v_item->>'department', '')),
      trim(COALESCE(v_item->>'year_of_study', '')),
      v_role,
      trim(COALESCE(v_item->>'batting_style', '')),
      trim(COALESCE(v_item->>'bowling_style', '')),
      COALESCE(NULLIF((v_item->>'base_price')::integer, 0), v_default_base),
      v_rating,
      v_action,
      COALESCE((v_item->>'is_marquee')::boolean, false),
      COALESCE(NULLIF(v_item->>'approval_status', ''), 'approved'),
      'available'
    )
    RETURNING id INTO v_new_id;

    IF NULLIF(trim(COALESCE(v_item->>'phone', '')), '') IS NOT NULL
       OR NULLIF(trim(COALESCE(v_item->>'email', '')), '') IS NOT NULL THEN
      INSERT INTO public.player_contacts (player_id, phone, email)
      VALUES (
        v_new_id,
        trim(COALESCE(v_item->>'phone', '')),
        trim(COALESCE(v_item->>'email', ''))
      );
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_start_player(uuid, boolean);
DROP FUNCTION IF EXISTS public.admin_start_player(uuid, boolean, uuid);
CREATE OR REPLACE FUNCTION public.admin_start_player(
  p_player_id uuid DEFAULT NULL,
  p_random boolean DEFAULT false,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_settings public.tournaments;
  v_player public.players;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status <> 'idle' THEN
    RAISE EXCEPTION 'Another player is currently on the block. Mark Sold/Unsold or Cancel first.';
  END IF;

  SELECT * INTO v_settings FROM public.tournaments WHERE id = v_tid;

  IF p_player_id IS NOT NULL THEN
    SELECT * INTO v_player
    FROM public.players
    WHERE id = p_player_id
      AND tournament_id = v_tid
      AND approval_status = 'approved'
      AND auction_status = 'available'
    FOR UPDATE;
  ELSIF p_random THEN
    SELECT * INTO v_player
    FROM public.players
    WHERE tournament_id = v_tid
      AND approval_status = 'approved'
      AND auction_status = 'available'
    ORDER BY random()
    LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT * INTO v_player
    FROM public.players
    WHERE tournament_id = v_tid
      AND approval_status = 'approved'
      AND auction_status = 'available'
    ORDER BY COALESCE(auction_order, 999999), created_at
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_player.id IS NULL THEN
    RAISE EXCEPTION 'No approved available players left in this tournament pool.';
  END IF;

  UPDATE public.players
  SET auction_status = 'on_block'
  WHERE id = v_player.id;

  UPDATE public.auction_state
  SET
    status = 'live',
    current_player_id = v_player.id,
    current_bid = v_player.base_price,
    leading_team_id = NULL,
    timer_ends_at = now() + make_interval(secs => v_settings.initial_timer_seconds),
    paused_remaining_ms = 0,
    round_number = v_state.round_number + 1,
    last_outcome = NULL,
    last_outcome_player_id = NULL,
    last_outcome_team_id = NULL,
    last_outcome_price = NULL,
    last_outcome_at = NULL,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_pause_auction();
DROP FUNCTION IF EXISTS public.admin_pause_auction(uuid);
CREATE OR REPLACE FUNCTION public.admin_pause_auction(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_rem_ms integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status <> 'live' THEN
    RAISE EXCEPTION 'Auction is not currently live.';
  END IF;

  v_rem_ms := GREATEST(0, floor(EXTRACT(EPOCH FROM (v_state.timer_ends_at - now())) * 1000)::integer);

  UPDATE public.auction_state
  SET
    status = 'paused',
    paused_remaining_ms = v_rem_ms,
    timer_ends_at = NULL,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_resume_auction();
DROP FUNCTION IF EXISTS public.admin_resume_auction(uuid);
CREATE OR REPLACE FUNCTION public.admin_resume_auction(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_ms integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status <> 'paused' THEN
    RAISE EXCEPTION 'Auction is not paused.';
  END IF;

  v_ms := CASE WHEN v_state.paused_remaining_ms > 0 THEN v_state.paused_remaining_ms ELSE 5000 END;

  UPDATE public.auction_state
  SET
    status = 'live',
    timer_ends_at = now() + (v_ms || ' milliseconds')::interval,
    paused_remaining_ms = 0,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_cancel_round();
DROP FUNCTION IF EXISTS public.admin_cancel_round(uuid);
CREATE OR REPLACE FUNCTION public.admin_cancel_round(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status = 'idle' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'No active round to cancel.';
  END IF;
  IF v_state.leading_team_id IS NOT NULL THEN
    RAISE EXCEPTION 'Bids have already been placed. Use Undo Last Bid first if needed.';
  END IF;

  UPDATE public.players
  SET auction_status = 'available'
  WHERE id = v_state.current_player_id;

  UPDATE public.auction_state
  SET
    status = 'idle',
    current_player_id = NULL,
    current_bid = 0,
    leading_team_id = NULL,
    timer_ends_at = NULL,
    paused_remaining_ms = 0,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.place_bid(uuid, integer);
DROP FUNCTION IF EXISTS public.place_bid(uuid, integer, uuid);
CREATE OR REPLACE FUNCTION public.place_bid(
  p_team_id uuid,
  p_bid_amount integer,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid;
  v_is_admin boolean;
  v_settings public.tournaments;
  v_state public.auction_state;
  v_player public.players;
  v_team public.teams;
  v_expected_bid integer;
  v_inc integer;
  v_squad_count integer;
  v_slots_left integer;
  v_min_reserve integer;
  v_new_timer timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Please log in to place a bid.';
  END IF;

  v_is_admin := public.is_admin();

  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id FOR UPDATE;
  IF v_team.id IS NULL THEN
    RAISE EXCEPTION 'Team not found.';
  END IF;

  v_tid := COALESCE(p_tournament_id, v_team.tournament_id, public.resolve_tournament_id(NULL));
  IF v_team.tournament_id <> v_tid THEN
    RAISE EXCEPTION 'Team does not belong to this tournament.';
  END IF;

  SELECT * INTO v_settings FROM public.tournaments WHERE id = v_tid;
  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;

  IF v_state.status <> 'live' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'Bidding is not live right now.';
  END IF;

  IF v_state.timer_ends_at IS NOT NULL AND now() > v_state.timer_ends_at THEN
    RAISE EXCEPTION 'Time is over! Waiting for auctioneer to confirm Sold or Unsold.';
  END IF;

  IF NOT v_is_admin THEN
    IF NOT v_settings.allow_owner_bidding THEN
      RAISE EXCEPTION 'Owner mobile bidding is currently disabled by the admin.';
    END IF;
    IF public.my_team_id(v_tid) IS DISTINCT FROM p_team_id THEN
      RAISE EXCEPTION 'You can only place bids for your own team.';
    END IF;
  END IF;

  SELECT * INTO v_player FROM public.players WHERE id = v_state.current_player_id;
  IF v_player.id IS NULL THEN
    RAISE EXCEPTION 'Current player record not found.';
  END IF;

  IF v_state.leading_team_id IS NULL THEN
    v_expected_bid := v_player.base_price;
  ELSE
    IF v_state.leading_team_id = p_team_id THEN
      RAISE EXCEPTION 'This team is already the leading bidder.';
    END IF;
    v_inc := CASE
      WHEN v_state.current_bid < v_settings.increment_threshold THEN v_settings.increment_low
      ELSE v_settings.increment_high
    END;
    v_expected_bid := v_state.current_bid + v_inc;
  END IF;

  IF p_bid_amount <> v_expected_bid THEN
    RAISE EXCEPTION 'Bid price changed. Next valid bid is % %.', v_expected_bid, v_settings.currency_label;
  END IF;

  SELECT count(*)::int INTO v_squad_count
  FROM public.players
  WHERE sold_team_id = p_team_id AND auction_status = 'sold';

  IF v_squad_count >= v_settings.max_squad_size THEN
    RAISE EXCEPTION 'Squad is full (maximum % players reached).', v_settings.max_squad_size;
  END IF;

  IF p_bid_amount > v_team.budget_remaining THEN
    RAISE EXCEPTION 'Insufficient budget. Remaining: % %.', v_team.budget_remaining, v_settings.currency_label;
  END IF;

  v_slots_left := GREATEST(0, v_settings.min_squad_size - (v_squad_count + 1));
  v_min_reserve := v_slots_left * v_settings.default_base_price;
  IF (v_team.budget_remaining - p_bid_amount) < v_min_reserve THEN
    RAISE EXCEPTION 'Bid exceeds max safe bid. You must reserve % % for % remaining minimum squad slot(s).',
      v_min_reserve, v_settings.currency_label, v_slots_left;
  END IF;

  v_new_timer := now() + make_interval(secs => v_settings.bid_reset_seconds);

  INSERT INTO public.bids (tournament_id, player_id, round_number, team_id, amount, placed_by_role, placed_by_user_id)
  VALUES (
    v_tid,
    v_state.current_player_id,
    v_state.round_number,
    p_team_id,
    p_bid_amount,
    CASE WHEN v_is_admin THEN 'admin' ELSE 'owner' END,
    auth.uid()
  );

  UPDATE public.auction_state
  SET
    current_bid = p_bid_amount,
    leading_team_id = p_team_id,
    timer_ends_at = v_new_timer,
    updated_at = now()
  WHERE tournament_id = v_tid;

  RETURN jsonb_build_object(
    'ok', true,
    'current_bid', p_bid_amount,
    'leading_team_id', p_team_id,
    'timer_ends_at', v_new_timer,
    'server_now', now()
  );
END;
$$;

DROP FUNCTION IF EXISTS public.admin_mark_sold();
DROP FUNCTION IF EXISTS public.admin_mark_sold(uuid);
CREATE OR REPLACE FUNCTION public.admin_mark_sold(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_team public.teams;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status = 'idle' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'No player is currently on the block.';
  END IF;
  IF v_state.leading_team_id IS NULL THEN
    RAISE EXCEPTION 'Cannot mark SOLD with no bids placed. Use Mark Unsold instead.';
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = v_state.leading_team_id FOR UPDATE;
  IF v_team.budget_remaining < v_state.current_bid THEN
    RAISE EXCEPTION 'Leading team does not have enough remaining budget.';
  END IF;

  UPDATE public.teams
  SET budget_remaining = budget_remaining - v_state.current_bid
  WHERE id = v_team.id;

  UPDATE public.players
  SET
    auction_status = 'sold',
    sold_team_id = v_team.id,
    sold_price = v_state.current_bid
  WHERE id = v_state.current_player_id;

  INSERT INTO public.auction_logs (tournament_id, player_id, round_number, action, team_id, amount)
  VALUES (v_tid, v_state.current_player_id, v_state.round_number, 'sold', v_team.id, v_state.current_bid);

  UPDATE public.auction_state
  SET
    status = 'idle',
    last_outcome = 'sold',
    last_outcome_player_id = v_state.current_player_id,
    last_outcome_team_id = v_team.id,
    last_outcome_price = v_state.current_bid,
    last_outcome_at = now(),
    current_player_id = NULL,
    current_bid = 0,
    leading_team_id = NULL,
    timer_ends_at = NULL,
    paused_remaining_ms = 0,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_mark_unsold();
DROP FUNCTION IF EXISTS public.admin_mark_unsold(uuid);
CREATE OR REPLACE FUNCTION public.admin_mark_unsold(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status = 'idle' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'No player is currently on the block.';
  END IF;

  UPDATE public.players
  SET
    auction_status = 'unsold',
    sold_team_id = NULL,
    sold_price = NULL
  WHERE id = v_state.current_player_id;

  INSERT INTO public.auction_logs (tournament_id, player_id, round_number, action, team_id, amount)
  VALUES (v_tid, v_state.current_player_id, v_state.round_number, 'unsold', NULL, NULL);

  UPDATE public.auction_state
  SET
    status = 'idle',
    last_outcome = 'unsold',
    last_outcome_player_id = v_state.current_player_id,
    last_outcome_team_id = NULL,
    last_outcome_price = NULL,
    last_outcome_at = now(),
    current_player_id = NULL,
    current_bid = 0,
    leading_team_id = NULL,
    timer_ends_at = NULL,
    paused_remaining_ms = 0,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_undo_last_bid();
DROP FUNCTION IF EXISTS public.admin_undo_last_bid(uuid);
CREATE OR REPLACE FUNCTION public.admin_undo_last_bid(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_settings public.tournaments;
  v_player public.players;
  v_last_bid public.bids;
  v_prev_bid public.bids;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_settings FROM public.tournaments WHERE id = v_tid;
  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;

  IF v_state.status = 'idle' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'No active round to undo a bid in.';
  END IF;

  SELECT * INTO v_last_bid
  FROM public.bids
  WHERE tournament_id = v_tid
    AND player_id = v_state.current_player_id
    AND round_number = v_state.round_number
    AND is_undone = false
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_last_bid.id IS NULL THEN
    RAISE EXCEPTION 'No bids have been placed in this round.';
  END IF;

  UPDATE public.bids SET is_undone = true WHERE id = v_last_bid.id;

  SELECT * INTO v_prev_bid
  FROM public.bids
  WHERE tournament_id = v_tid
    AND player_id = v_state.current_player_id
    AND round_number = v_state.round_number
    AND is_undone = false
  ORDER BY created_at DESC
  LIMIT 1;

  SELECT * INTO v_player FROM public.players WHERE id = v_state.current_player_id;

  UPDATE public.auction_state
  SET
    current_bid = COALESCE(v_prev_bid.amount, v_player.base_price),
    leading_team_id = v_prev_bid.team_id,
    timer_ends_at = CASE
      WHEN v_state.status = 'live' THEN now() + make_interval(secs => v_settings.bid_reset_seconds)
      ELSE NULL
    END,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_undo_last_outcome();
DROP FUNCTION IF EXISTS public.admin_undo_last_outcome(uuid);
CREATE OR REPLACE FUNCTION public.admin_undo_last_outcome(p_tournament_id uuid DEFAULT NULL)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_log public.auction_logs;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;
  IF v_state.status <> 'idle' THEN
    RAISE EXCEPTION 'Finish or cancel the current player before undoing a past result.';
  END IF;

  SELECT * INTO v_log
  FROM public.auction_logs
  WHERE tournament_id = v_tid AND is_undone = false
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_log.id IS NULL THEN
    RAISE EXCEPTION 'No completed sale or unsold record to undo.';
  END IF;

  UPDATE public.auction_logs SET is_undone = true WHERE id = v_log.id;

  IF v_log.action = 'sold' AND v_log.team_id IS NOT NULL AND v_log.amount IS NOT NULL THEN
    UPDATE public.teams
    SET budget_remaining = budget_remaining + v_log.amount
    WHERE id = v_log.team_id;
  END IF;

  UPDATE public.players
  SET
    auction_status = 'available',
    sold_team_id = NULL,
    sold_price = NULL
  WHERE id = v_log.player_id;

  UPDATE public.auction_state
  SET
    last_outcome = NULL,
    last_outcome_player_id = NULL,
    last_outcome_team_id = NULL,
    last_outcome_price = NULL,
    last_outcome_at = NULL,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_reauction_unsold(uuid);
DROP FUNCTION IF EXISTS public.admin_reauction_unsold(uuid, uuid);
CREATE OR REPLACE FUNCTION public.admin_reauction_unsold(
  p_player_id uuid DEFAULT NULL,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  IF p_player_id IS NOT NULL THEN
    UPDATE public.players
    SET auction_status = 'available'
    WHERE id = p_player_id AND auction_status = 'unsold';
  ELSE
    UPDATE public.players
    SET auction_status = 'available'
    WHERE tournament_id = v_tid AND auction_status = 'unsold';
  END IF;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

DROP FUNCTION IF EXISTS public.admin_reset_auction(text);
DROP FUNCTION IF EXISTS public.admin_reset_auction(text, uuid);
CREATE OR REPLACE FUNCTION public.admin_reset_auction(
  p_confirmation text,
  p_tournament_id uuid DEFAULT NULL
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  IF trim(COALESCE(p_confirmation, '')) <> 'RESET AUCTION' THEN
    RAISE EXCEPTION 'Confirmation text did not match RESET AUCTION.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE tournament_id = v_tid FOR UPDATE;

  UPDATE public.teams
  SET budget_remaining = initial_budget
  WHERE tournament_id = v_tid;

  UPDATE public.players
  SET
    auction_status = 'available',
    sold_team_id = NULL,
    sold_price = NULL
  WHERE tournament_id = v_tid;

  DELETE FROM public.bids WHERE tournament_id = v_tid;
  DELETE FROM public.auction_logs WHERE tournament_id = v_tid;

  UPDATE public.auction_state
  SET
    status = 'idle',
    current_player_id = NULL,
    current_bid = 0,
    leading_team_id = NULL,
    timer_ends_at = NULL,
    paused_remaining_ms = 0,
    round_number = 0,
    last_outcome = NULL,
    last_outcome_player_id = NULL,
    last_outcome_team_id = NULL,
    last_outcome_price = NULL,
    last_outcome_at = NULL,
    updated_at = now()
  WHERE tournament_id = v_tid
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 11. Lock down & grant execute permissions
REVOKE ALL ON FUNCTION public.admin_create_tournament(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_tournament(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, boolean, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_set_active_tournament(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_active_tournament(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_tournament(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_tournament(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_setup_default_teams(integer, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_setup_default_teams(integer, integer, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.register_player(text, text, text, text, text, text, text, text, text, integer, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_player(text, text, text, text, text, text, text, text, text, integer, text, uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.place_bid(uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_bid(uuid, integer, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_settings(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_settings(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_save_team(uuid, text, text, text, integer, integer, integer, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_team(uuid, text, text, text, integer, integer, integer, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_apply_budget_to_all(integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_apply_budget_to_all(integer, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_assign_user_role(text, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_user_role(text, text, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text, text, integer, text, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text, text, integer, text, boolean, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_player(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_player(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_import_players(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_players(jsonb, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_start_player(uuid, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_start_player(uuid, boolean, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_pause_auction(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_pause_auction(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_resume_auction(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_resume_auction(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_cancel_round(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cancel_round(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_mark_sold(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_mark_sold(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_mark_unsold(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_mark_unsold(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_undo_last_bid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_undo_last_bid(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_undo_last_outcome(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_undo_last_outcome(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_reauction_unsold(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reauction_unsold(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_reset_auction(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reset_auction(text, uuid) TO authenticated;
