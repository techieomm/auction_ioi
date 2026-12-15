-- ============================================================
-- Golden Willow Cup - 01_schema.sql
-- Run this FIRST in Supabase SQL Editor.
-- ============================================================

-- 1. Tournament & Auction Settings (single row, id = 1)
CREATE TABLE IF NOT EXISTS public.auction_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tournament_name text NOT NULL DEFAULT 'College Premier League',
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
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Teams (8 teams by default, fully editable in /admin)
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  short_code text NOT NULL UNIQUE,
  color_hex text NOT NULL DEFAULT '#D4AF37',
  initial_budget integer NOT NULL DEFAULT 100000 CHECK (initial_budget >= 0),
  budget_remaining integer NOT NULL DEFAULT 100000 CHECK (budget_remaining >= 0),
  display_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. User Profiles (links auth.users to role: 'admin' or 'owner', and optional team_id)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('admin', 'owner')),
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Players (publicly visible once approved; NO phone column here for security)
CREATE TABLE IF NOT EXISTS public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  department text NOT NULL DEFAULT '',
  year_of_study text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper')),
  batting_style text NOT NULL DEFAULT '',
  bowling_style text NOT NULL DEFAULT '',
  skill_rating integer CHECK (skill_rating IS NULL OR (skill_rating >= 1 AND skill_rating <= 10)),
  legal_bowling_action text NOT NULL DEFAULT 'N/A' CHECK (legal_bowling_action IN ('Yes', 'No', 'N/A')),
  is_marquee boolean NOT NULL DEFAULT false,
  photo_url text,
  base_price integer NOT NULL DEFAULT 100 CHECK (base_price > 0),
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  auction_status text NOT NULL DEFAULT 'available' CHECK (auction_status IN ('available', 'on_block', 'sold', 'unsold')),
  sold_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  sold_price integer CHECK (sold_price IS NULL OR sold_price >= 0),
  auction_order integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Player Contacts (Admin-only private table for phone numbers & emails)
CREATE TABLE IF NOT EXISTS public.player_contacts (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  phone text DEFAULT '',
  email text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Live Auction State (single row, id = 1, locked via FOR UPDATE in RPCs)
CREATE TABLE IF NOT EXISTS public.auction_state (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status text NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'live', 'paused')),
  current_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  current_bid integer NOT NULL DEFAULT 0,
  leading_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  timer_ends_at timestamptz,
  paused_remaining_ms integer NOT NULL DEFAULT 0,
  round_number integer NOT NULL DEFAULT 0,
  last_outcome text CHECK (last_outcome IS NULL OR last_outcome IN ('sold', 'unsold')),
  last_outcome_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  last_outcome_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  last_outcome_price integer,
  last_outcome_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Bids History (every bid placed in each round)
CREATE TABLE IF NOT EXISTS public.bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  round_number integer NOT NULL,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount > 0),
  placed_by_role text NOT NULL CHECK (placed_by_role IN ('admin', 'owner')),
  placed_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  is_undone boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Auction Logs (used for Undo Last Sold/Unsold and audit trail)
CREATE TABLE IF NOT EXISTS public.auction_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  round_number integer NOT NULL,
  action text NOT NULL CHECK (action IN ('sold', 'unsold')),
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  amount integer,
  is_undone boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_players_approval_auction ON public.players(approval_status, auction_status);
CREATE INDEX IF NOT EXISTS idx_players_sold_team ON public.players(sold_team_id);
CREATE INDEX IF NOT EXISTS idx_bids_player_round ON public.bids(player_id, round_number, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auction_logs_created ON public.auction_logs(created_at DESC);

-- Automatic updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auction_settings_updated ON public.auction_settings;
CREATE TRIGGER trg_auction_settings_updated
BEFORE UPDATE ON public.auction_settings
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_teams_updated ON public.teams;
CREATE TRIGGER trg_teams_updated
BEFORE UPDATE ON public.teams
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated ON public.profiles;
CREATE TRIGGER trg_profiles_updated
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_players_updated ON public.players;
CREATE TRIGGER trg_players_updated
BEFORE UPDATE ON public.players
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile with role='owner' whenever a new user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  VALUES (NEW.id, NEW.email, 'owner')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Prevent non-admin users from changing their own role or team_id
CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_is_admin boolean;
BEGIN
  -- Allow changes run directly from Supabase SQL Editor (postgres/supabase_admin)
  IF auth.uid() IS NULL AND current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  ) INTO v_caller_is_admin;

  IF NOT v_caller_is_admin THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.team_id IS DISTINCT FROM OLD.team_id THEN
      RAISE EXCEPTION 'Only an admin can change user roles or assigned teams.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_role ON public.profiles;
CREATE TRIGGER trg_protect_profile_role
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_role();

-- Storage Bucket for Player Photos (2 MB max, images only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'player-photos',
  'player-photos',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Enable Supabase Realtime on live tables
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_state; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.teams; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.players; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.bids; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_settings; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
