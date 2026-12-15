-- ============================================================
-- College Premier League - 04_seed.sql
-- Run this FOURTH in Supabase SQL Editor.
-- Initializes only the required single settings row and live
-- auction state row (no mock teams or mock players).
-- Create your own real teams and players inside /admin.
-- ============================================================

INSERT INTO public.auction_settings (
  id, tournament_name, currency_label, default_budget,
  min_squad_size, max_squad_size, default_base_price,
  increment_threshold, increment_low, increment_high,
  initial_timer_seconds, bid_reset_seconds, allow_owner_bidding
)
VALUES (
  1, 'College Premier League', 'Pts', 100000,
  11, 15, 100,
  500, 50, 100,
  30, 15, true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.auction_state (id, status, current_bid, paused_remaining_ms, round_number)
VALUES (1, 'idle', 0, 0, 0)
ON CONFLICT (id) DO NOTHING;
