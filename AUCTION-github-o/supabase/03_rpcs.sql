-- ============================================================
-- Golden Willow Cup - 03_rpcs.sql
-- Run this THIRD in Supabase SQL Editor.
-- All bidding, sales, undo, and admin actions go through locked RPCs.
-- ============================================================

-- 1. Server time helper (so all countdowns use Postgres clock, never device clock)
CREATE OR REPLACE FUNCTION public.get_server_time()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT now();
$$;

-- 2. Public player registration (writes player + private phone number atomically)
CREATE OR REPLACE FUNCTION public.register_player(
  p_full_name text,
  p_department text,
  p_year_of_study text,
  p_phone text,
  p_role text,
  p_batting_style text,
  p_bowling_style text,
  p_photo_url text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_player_id uuid;
  v_base_price integer;
BEGIN
  IF length(trim(COALESCE(p_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Please enter your full name.';
  END IF;
  IF length(trim(COALESCE(p_department, ''))) < 1 THEN
    RAISE EXCEPTION 'Please enter your department.';
  END IF;
  IF length(trim(COALESCE(p_year_of_study, ''))) < 1 THEN
    RAISE EXCEPTION 'Please enter your year of study.';
  END IF;
  IF length(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'Please enter a valid phone number.';
  END IF;
  IF p_role NOT IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper') THEN
    RAISE EXCEPTION 'Invalid player role.';
  END IF;

  SELECT default_base_price INTO v_base_price FROM public.auction_settings WHERE id = 1;
  v_base_price := COALESCE(v_base_price, 100);

  INSERT INTO public.players (
    full_name, department, year_of_study, role,
    batting_style, bowling_style, photo_url,
    base_price, approval_status, auction_status
  )
  VALUES (
    trim(p_full_name),
    trim(p_department),
    trim(p_year_of_study),
    p_role,
    trim(COALESCE(p_batting_style, '')),
    trim(COALESCE(p_bowling_style, '')),
    NULLIF(trim(COALESCE(p_photo_url, '')), ''),
    v_base_price,
    'pending',
    'available'
  )
  RETURNING id INTO v_player_id;

  INSERT INTO public.player_contacts (player_id, phone)
  VALUES (v_player_id, trim(p_phone));

  RETURN v_player_id;
END;
$$;

-- 3. Admin: Update Tournament Settings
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
  p_allow_owner_bidding boolean
)
RETURNS public.auction_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.auction_settings;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF p_max_squad_size < p_min_squad_size THEN
    RAISE EXCEPTION 'Maximum squad size must be at least minimum squad size.';
  END IF;

  UPDATE public.auction_settings
  SET
    tournament_name = trim(p_tournament_name),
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
  WHERE id = 1
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 4. Admin: Create or Update a Team
CREATE OR REPLACE FUNCTION public.admin_save_team(
  p_team_id uuid,
  p_name text,
  p_short_code text,
  p_color_hex text,
  p_initial_budget integer,
  p_budget_remaining integer,
  p_display_order integer
)
RETURNS public.teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team public.teams;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  IF p_team_id IS NULL THEN
    INSERT INTO public.teams (name, short_code, color_hex, initial_budget, budget_remaining, display_order)
    VALUES (trim(p_name), upper(trim(p_short_code)), trim(p_color_hex), p_initial_budget, COALESCE(p_budget_remaining, p_initial_budget), COALESCE(p_display_order, 1))
    RETURNING * INTO v_team;
  ELSE
    UPDATE public.teams
    SET
      name = trim(p_name),
      short_code = upper(trim(p_short_code)),
      color_hex = trim(p_color_hex),
      initial_budget = p_initial_budget,
      budget_remaining = p_budget_remaining,
      display_order = COALESCE(p_display_order, display_order)
    WHERE id = p_team_id
    RETURNING * INTO v_team;
  END IF;

  RETURN v_team;
END;
$$;

-- 5. Admin: Apply Budget to All Teams (recalculates remaining = budget - already spent)
CREATE OR REPLACE FUNCTION public.admin_apply_budget_to_all(p_budget integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    ), 0));
END;
$$;

-- 6. Admin: Delete a Team (only if it has no sold players)
CREATE OR REPLACE FUNCTION public.admin_delete_team(p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT count(*)::int INTO v_count
  FROM public.players
  WHERE sold_team_id = p_team_id AND auction_status = 'sold';

  IF v_count > 0 THEN
    RAISE EXCEPTION 'Cannot delete a team that already has sold players.';
  END IF;

  DELETE FROM public.teams WHERE id = p_team_id;
END;
$$;

-- 7. Admin: Assign a registered user (by email) as Team Owner or Admin
CREATE OR REPLACE FUNCTION public.admin_assign_user_role(
  p_email text,
  p_role text,
  p_team_id uuid DEFAULT NULL
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF p_role NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Role must be admin or owner.';
  END IF;

  UPDATE public.profiles
  SET
    role = p_role,
    team_id = CASE WHEN p_role = 'owner' THEN p_team_id ELSE NULL END
  WHERE lower(email) = lower(trim(p_email))
  RETURNING * INTO v_profile;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'No user found with email %. Ask them to sign up first.', p_email;
  END IF;

  RETURN v_profile;
END;
$$;

-- 8. Admin: Approve or Reject a Player Registration
CREATE OR REPLACE FUNCTION public.admin_review_player(
  p_player_id uuid,
  p_approval_status text,
  p_base_price integer DEFAULT NULL
)
RETURNS public.players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_player public.players;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;
  IF p_approval_status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid approval status.';
  END IF;

  UPDATE public.players
  SET
    approval_status = p_approval_status,
    base_price = COALESCE(p_base_price, base_price)
  WHERE id = p_player_id
  RETURNING * INTO v_player;

  RETURN v_player;
END;
$$;

-- 9. Admin: Create or Edit a Player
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
  p_photo_url text DEFAULT NULL
)
RETURNS public.players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_player public.players;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  IF p_player_id IS NULL THEN
    INSERT INTO public.players (
      full_name, department, year_of_study, role,
      batting_style, bowling_style, base_price,
      approval_status, auction_status, photo_url
    )
    VALUES (
      trim(p_full_name), trim(COALESCE(p_department, '')), trim(COALESCE(p_year_of_study, '')),
      p_role, trim(COALESCE(p_batting_style, '')), trim(COALESCE(p_bowling_style, '')),
      COALESCE(p_base_price, 100), COALESCE(p_approval_status, 'approved'), 'available',
      NULLIF(trim(COALESCE(p_photo_url, '')), '')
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
      photo_url = COALESCE(NULLIF(trim(COALESCE(p_photo_url, '')), ''), photo_url)
    WHERE id = p_player_id
    RETURNING * INTO v_player;
  END IF;

  IF NULLIF(trim(COALESCE(p_phone, '')), '') IS NOT NULL THEN
    INSERT INTO public.player_contacts (player_id, phone)
    VALUES (v_player.id, trim(p_phone))
    ON CONFLICT (player_id) DO UPDATE SET phone = EXCLUDED.phone;
  END IF;

  RETURN v_player;
END;
$$;

-- 10. Admin: Delete a Player (not allowed while currently on the block)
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

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
  IF v_state.current_player_id = p_player_id THEN
    RAISE EXCEPTION 'Cannot delete the player currently on the auction block.';
  END IF;

  DELETE FROM public.players WHERE id = p_player_id;
END;
$$;

-- 11. Admin: Bulk Import Players from Excel JSON
CREATE OR REPLACE FUNCTION public.admin_import_players(p_players jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_count integer := 0;
  v_default_base integer;
  v_new_id uuid;
  v_role text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT default_base_price INTO v_default_base FROM public.auction_settings WHERE id = 1;
  v_default_base := COALESCE(v_default_base, 100);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_players)
  LOOP
    v_role := COALESCE(v_item->>'role', 'Batsman');
    IF v_role NOT IN ('Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper') THEN
      v_role := 'Batsman';
    END IF;

    INSERT INTO public.players (
      full_name, department, year_of_study, role,
      batting_style, bowling_style, base_price,
      approval_status, auction_status
    )
    VALUES (
      trim(v_item->>'full_name'),
      trim(COALESCE(v_item->>'department', '')),
      trim(COALESCE(v_item->>'year_of_study', '')),
      v_role,
      trim(COALESCE(v_item->>'batting_style', '')),
      trim(COALESCE(v_item->>'bowling_style', '')),
      COALESCE(NULLIF((v_item->>'base_price')::integer, 0), v_default_base),
      COALESCE(NULLIF(v_item->>'approval_status', ''), 'approved'),
      'available'
    )
    RETURNING id INTO v_new_id;

    IF NULLIF(trim(COALESCE(v_item->>'phone', '')), '') IS NOT NULL THEN
      INSERT INTO public.player_contacts (player_id, phone)
      VALUES (v_new_id, trim(v_item->>'phone'));
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- 12. Admin: Start Auction for Next Player (Manual ID or Random)
CREATE OR REPLACE FUNCTION public.admin_start_player(
  p_player_id uuid DEFAULT NULL,
  p_random boolean DEFAULT false
)
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
  v_settings public.auction_settings;
  v_player public.players;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
  IF v_state.status <> 'idle' THEN
    RAISE EXCEPTION 'Another player is currently on the block. Mark Sold/Unsold or Cancel first.';
  END IF;

  SELECT * INTO v_settings FROM public.auction_settings WHERE id = 1;

  IF p_player_id IS NOT NULL THEN
    SELECT * INTO v_player
    FROM public.players
    WHERE id = p_player_id AND approval_status = 'approved' AND auction_status = 'available'
    FOR UPDATE;
  ELSIF p_random THEN
    SELECT * INTO v_player
    FROM public.players
    WHERE approval_status = 'approved' AND auction_status = 'available'
    ORDER BY random()
    LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT * INTO v_player
    FROM public.players
    WHERE approval_status = 'approved' AND auction_status = 'available'
    ORDER BY COALESCE(auction_order, 999999), created_at
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_player.id IS NULL THEN
    RAISE EXCEPTION 'No approved available players left in the pool.';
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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 13. Admin: Pause Auction Timer
CREATE OR REPLACE FUNCTION public.admin_pause_auction()
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
  v_rem_ms integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 14. Admin: Resume Auction Timer
CREATE OR REPLACE FUNCTION public.admin_resume_auction()
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
  v_ms integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
  IF v_state.status <> 'paused' THEN
    RAISE EXCEPTION 'Auction is not paused.';
  END IF;

  -- If paused with 0s left, give 5 seconds so teams/admin can react
  v_ms := CASE WHEN v_state.paused_remaining_ms > 0 THEN v_state.paused_remaining_ms ELSE 5000 END;

  UPDATE public.auction_state
  SET
    status = 'live',
    timer_ends_at = now() + (v_ms || ' milliseconds')::interval,
    paused_remaining_ms = 0,
    updated_at = now()
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 15. Admin: Cancel Current Unbid Round (puts player back into available pool)
CREATE OR REPLACE FUNCTION public.admin_cancel_round()
RETURNS public.auction_state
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

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 16. Core Bidding Function (used by BOTH Team Owners and Admin)
-- Locks auction_state FOR UPDATE so two bids cannot both win.
CREATE OR REPLACE FUNCTION public.place_bid(
  p_team_id uuid,
  p_bid_amount integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
  v_settings public.auction_settings;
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

  SELECT * INTO v_settings FROM public.auction_settings WHERE id = 1;
  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;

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
    IF public.my_team_id() IS DISTINCT FROM p_team_id THEN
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

  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id FOR UPDATE;
  IF v_team.id IS NULL THEN
    RAISE EXCEPTION 'Team not found.';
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

  INSERT INTO public.bids (player_id, round_number, team_id, amount, placed_by_role, placed_by_user_id)
  VALUES (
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
  WHERE id = 1;

  RETURN jsonb_build_object(
    'ok', true,
    'current_bid', p_bid_amount,
    'leading_team_id', p_team_id,
    'timer_ends_at', v_new_timer,
    'server_now', now()
  );
END;
$$;

-- 17. Admin: Confirm SOLD
CREATE OR REPLACE FUNCTION public.admin_mark_sold()
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
  v_team public.teams;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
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

  INSERT INTO public.auction_logs (player_id, round_number, action, team_id, amount)
  VALUES (v_state.current_player_id, v_state.round_number, 'sold', v_team.id, v_state.current_bid);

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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 18. Admin: Confirm UNSOLD
CREATE OR REPLACE FUNCTION public.admin_mark_unsold()
RETURNS public.auction_state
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

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
  IF v_state.status = 'idle' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'No player is currently on the block.';
  END IF;

  UPDATE public.players
  SET
    auction_status = 'unsold',
    sold_team_id = NULL,
    sold_price = NULL
  WHERE id = v_state.current_player_id;

  INSERT INTO public.auction_logs (player_id, round_number, action, team_id, amount)
  VALUES (v_state.current_player_id, v_state.round_number, 'unsold', NULL, NULL);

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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 19. Admin: Undo the Most Recent Bid in the Current Round
CREATE OR REPLACE FUNCTION public.admin_undo_last_bid()
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
  v_settings public.auction_settings;
  v_player public.players;
  v_last_bid public.bids;
  v_prev_bid public.bids;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_settings FROM public.auction_settings WHERE id = 1;
  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;

  IF v_state.status = 'idle' OR v_state.current_player_id IS NULL THEN
    RAISE EXCEPTION 'No active round to undo a bid in.';
  END IF;

  SELECT * INTO v_last_bid
  FROM public.bids
  WHERE player_id = v_state.current_player_id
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
  WHERE player_id = v_state.current_player_id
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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 20. Admin: Undo Last Finalized Sale or Unsold Result (refunds team budget)
CREATE OR REPLACE FUNCTION public.admin_undo_last_outcome()
RETURNS public.auction_state
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state public.auction_state;
  v_log public.auction_logs;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;
  IF v_state.status <> 'idle' THEN
    RAISE EXCEPTION 'Finish or cancel the current player before undoing a past result.';
  END IF;

  SELECT * INTO v_log
  FROM public.auction_logs
  WHERE is_undone = false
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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- 21. Admin: Re-auction One or All Unsold Players
CREATE OR REPLACE FUNCTION public.admin_reauction_unsold(p_player_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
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
    WHERE auction_status = 'unsold';
  END IF;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 22. Admin: Full Auction Reset (requires exact confirmation string)
CREATE OR REPLACE FUNCTION public.admin_reset_auction(p_confirmation text)
RETURNS public.auction_state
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

  IF trim(COALESCE(p_confirmation, '')) <> 'RESET AUCTION' THEN
    RAISE EXCEPTION 'Confirmation text did not match RESET AUCTION.';
  END IF;

  SELECT * INTO v_state FROM public.auction_state WHERE id = 1 FOR UPDATE;

  UPDATE public.teams
  SET budget_remaining = initial_budget;

  UPDATE public.players
  SET
    auction_status = 'available',
    sold_team_id = NULL,
    sold_price = NULL;

  DELETE FROM public.bids;
  DELETE FROM public.auction_logs;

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
  WHERE id = 1
  RETURNING * INTO v_state;

  RETURN v_state;
END;
$$;

-- Lock down execute permissions on all functions
REVOKE ALL ON FUNCTION public.get_server_time() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_server_time() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.register_player(text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_player(text, text, text, text, text, text, text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.place_bid(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_bid(uuid, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_settings(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_settings(text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_save_team(uuid, text, text, text, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_team(uuid, text, text, text, integer, integer, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_apply_budget_to_all(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_apply_budget_to_all(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_team(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_team(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_assign_user_role(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_user_role(text, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_review_player(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_review_player(uuid, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_player(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_player(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_import_players(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_players(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_start_player(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_start_player(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_pause_auction() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_pause_auction() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_resume_auction() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_resume_auction() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_cancel_round() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cancel_round() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_mark_sold() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_mark_sold() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_mark_unsold() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_mark_unsold() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_undo_last_bid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_undo_last_bid() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_undo_last_outcome() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_undo_last_outcome() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_reauction_unsold(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reauction_unsold(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_reset_auction(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reset_auction(text) TO authenticated;
