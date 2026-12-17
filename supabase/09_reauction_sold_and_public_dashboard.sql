-- Re-auction all previously sold players while refunding their teams.
-- Run after 07_multi_tournament_and_logos.sql in Supabase SQL Editor.
CREATE OR REPLACE FUNCTION public.admin_reauction_sold(p_tournament_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid uuid := public.resolve_tournament_id(p_tournament_id);
  v_state public.auction_state;
  v_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.';
  END IF;

  SELECT * INTO v_state
  FROM public.auction_state
  WHERE tournament_id = v_tid
  FOR UPDATE;

  IF v_state.status <> 'idle' OR v_state.current_player_id IS NOT NULL THEN
    RAISE EXCEPTION 'Finish or cancel the current player before starting a full re-auction.';
  END IF;

  -- Refund the exact sale amount to each original team.
  WITH refunds AS (
    SELECT sold_team_id AS team_id, SUM(sold_price)::integer AS amount
    FROM public.players
    WHERE tournament_id = v_tid
      AND auction_status = 'sold'
      AND sold_team_id IS NOT NULL
      AND sold_price IS NOT NULL
    GROUP BY sold_team_id
  )
  UPDATE public.teams AS t
  SET budget_remaining = t.budget_remaining + refunds.amount
  FROM refunds
  WHERE t.id = refunds.team_id
    AND t.tournament_id = v_tid;

  -- Keep audit records and bids, but mark old sold outcomes as undone.
  UPDATE public.auction_logs AS l
  SET is_undone = true
  FROM public.players AS p
  WHERE l.tournament_id = v_tid
    AND l.player_id = p.id
    AND p.tournament_id = v_tid
    AND p.auction_status = 'sold'
    AND l.action = 'sold'
    AND l.is_undone = false;

  UPDATE public.players
  SET auction_status = 'unsold',
      sold_team_id = NULL,
      sold_price = NULL
  WHERE tournament_id = v_tid
    AND auction_status = 'sold';
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.auction_state
  SET last_outcome = NULL,
      last_outcome_player_id = NULL,
      last_outcome_team_id = NULL,
      last_outcome_price = NULL,
      last_outcome_at = NULL,
      updated_at = now()
  WHERE tournament_id = v_tid;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reauction_sold(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reauction_sold(uuid) TO authenticated;
