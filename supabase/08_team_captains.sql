-- ============================================================
-- College Premier League - 08_team_captains.sql
-- Safe, idempotent migration to enable assigning Team Captains
-- BEFORE (or during) the auction.
-- Run this in Supabase SQL Editor.
-- ============================================================

-- 1. Add captain columns to teams & players
ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS captain_name text,
  ADD COLUMN IF NOT EXISTS captain_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL;

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS is_captain boolean NOT NULL DEFAULT false;

-- 2. RPC: Assign, update, or clear a Team Captain
DROP FUNCTION IF EXISTS public.admin_assign_captain(uuid, uuid, text, integer, boolean);
CREATE OR REPLACE FUNCTION public.admin_assign_captain(
  p_team_id uuid,
  p_captain_player_id uuid DEFAULT NULL,
  p_captain_name text DEFAULT NULL,
  p_captain_price integer DEFAULT 0,
  p_lock_in_squad boolean DEFAULT true
)
RETURNS public.teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team public.teams;
  v_player public.players;
  v_old_player public.players;
  v_price integer := GREATEST(0, COALESCE(p_captain_price, 0));
  v_new_budget integer;
  v_other_team_name text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id FOR UPDATE;
  IF v_team.id IS NULL THEN
    RAISE EXCEPTION 'Team not found.';
  END IF;

  v_new_budget := v_team.budget_remaining;

  -- Release previous captain player if changing or clearing captain
  IF v_team.captain_player_id IS NOT NULL
     AND (p_captain_player_id IS NULL OR p_captain_player_id <> v_team.captain_player_id) THEN
    SELECT * INTO v_old_player FROM public.players WHERE id = v_team.captain_player_id FOR UPDATE;
    IF v_old_player.id IS NOT NULL THEN
      IF v_old_player.auction_status = 'sold' AND v_old_player.sold_team_id = v_team.id THEN
        v_new_budget := v_new_budget + COALESCE(v_old_player.sold_price, 0);
        UPDATE public.players
        SET
          is_captain = false,
          auction_status = 'available',
          sold_team_id = NULL,
          sold_price = NULL
        WHERE id = v_old_player.id;
      ELSE
        UPDATE public.players SET is_captain = false WHERE id = v_old_player.id;
      END IF;
    END IF;
  END IF;

  IF p_captain_player_id IS NOT NULL THEN
    SELECT * INTO v_player FROM public.players WHERE id = p_captain_player_id FOR UPDATE;
    IF v_player.id IS NULL THEN
      RAISE EXCEPTION 'Selected player not found.';
    END IF;
    IF v_player.auction_status = 'on_block' THEN
      RAISE EXCEPTION 'Cannot assign a player who is currently live on the auction block.';
    END IF;
    IF v_player.auction_status = 'sold' AND v_player.sold_team_id IS DISTINCT FROM p_team_id THEN
      RAISE EXCEPTION 'This player is already in another team squad.';
    END IF;

    SELECT name INTO v_other_team_name
    FROM public.teams
    WHERE captain_player_id = p_captain_player_id AND id <> p_team_id
    LIMIT 1;
    IF v_other_team_name IS NOT NULL THEN
      RAISE EXCEPTION 'This player is already assigned as captain of %.', v_other_team_name;
    END IF;

    IF p_lock_in_squad THEN
      IF v_player.auction_status = 'sold' AND v_player.sold_team_id = p_team_id THEN
        v_new_budget := v_new_budget + COALESCE(v_player.sold_price, 0);
      END IF;

      IF v_new_budget < v_price THEN
        RAISE EXCEPTION 'Insufficient team purse (% remaining) for captain price %.', v_new_budget, v_price;
      END IF;

      v_new_budget := v_new_budget - v_price;

      UPDATE public.players
      SET
        is_captain = true,
        approval_status = 'approved',
        auction_status = 'sold',
        sold_team_id = p_team_id,
        sold_price = v_price
      WHERE id = v_player.id;
    ELSE
      UPDATE public.players
      SET is_captain = true
      WHERE id = v_player.id;
    END IF;

    UPDATE public.teams
    SET
      captain_player_id = v_player.id,
      captain_name = COALESCE(NULLIF(trim(COALESCE(p_captain_name, '')), ''), v_player.full_name),
      budget_remaining = v_new_budget
    WHERE id = p_team_id
    RETURNING * INTO v_team;
  ELSE
    UPDATE public.teams
    SET
      captain_player_id = NULL,
      captain_name = NULLIF(trim(COALESCE(p_captain_name, '')), ''),
      budget_remaining = v_new_budget
    WHERE id = p_team_id
    RETURNING * INTO v_team;
  END IF;

  RETURN v_team;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_captain(uuid, uuid, text, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_captain(uuid, uuid, text, integer, boolean) TO authenticated;
