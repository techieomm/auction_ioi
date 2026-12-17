# Cricket Auction Platform (Multi-Tournament Edition)

Real-time T20 Player Auction app built with React, Vite, and Supabase.

## Key Features
- **Multiple Tournaments**: Create, switch, and manage independent tournaments (each with its own teams, purses, players, bids, and live auction stage).
- **Custom Teams, Logos & Purses**: Create 6 teams (or any count), set custom names, short codes, team colors, upload or link custom team logos, and configure per-team or league-wide purses.
- **Role-Based Instant Login**: Admins land directly in the **Admin Control Room** (`/admin` Command Overview); Team Owners land directly on their **Owner Bidding Paddle** (`/team`).
- **Admin Command Overview**: See all teams, logos, remaining purses, max safe bids, assigned owners, bought squads, live bid ticker, and sale logs at a glance.
- **Big Screen Broadcast (`/screen`)**: 1920×1080 projector display with circular shot clock, team logos, sound effects, gold confetti, and SOLD/UNSOLD stamp.
- **Excel Import / Export**: Bulk import players and export multi-sheet `.xlsx` auction results.

## Supabase Setup
1. For a fresh database, run `supabase/01_schema.sql`, `02_rls.sql`, `03_rpcs.sql`, `04_seed.sql`, `05_make_admin.sql` (update with your admin email), and `06_add_form_fields_and_import.sql` in order.
2. **Important (Existing & New Databases):** Run `supabase/07_multi_tournament_and_logos.sql` and `supabase/08_team_captains.sql` in the Supabase SQL Editor to enable multiple tournaments, custom team logos, per-tournament owner mapping, and pre-auction team captain assignment.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env` (for local dev) or Vercel Environment Variables.

## Re-auction Sold Players + Public Dashboard

1. In Supabase SQL Editor, run `supabase/09_reauction_sold_and_public_dashboard.sql` after the existing `07_multi_tournament_and_logos.sql` migration.
2. Deploy the updated app. The public dashboard is available at `/dashboard` and does not require login.
3. In `/admin`, use **Refund & Re-auction Sold** to refund the original sale amounts to teams and return all sold players to the available pool. The action is blocked while an auction round is active and requires typing `REFUND AND RE-AUCTION`.

Previous bid rows and auction log rows are retained for audit/history. Previous sold log entries are marked undone so they no longer appear as current sales.

## Re-auction Sold Players + Public Dashboard

1. In Supabase SQL Editor, run `supabase/09_reauction_sold_and_public_dashboard.sql` after the existing `07_multi_tournament_and_logos.sql` migration.
2. Deploy the updated app. The public dashboard is available at `/dashboard` and does not require login.
3. In `/admin`, use **Refund & Re-auction Sold** to refund the original sale amounts to teams and return all sold players to the available pool. The action is blocked while an auction round is active and requires typing `REFUND AND RE-AUCTION`.

Previous bid rows and auction log rows are retained for audit/history. Previous sold log entries are marked undone so they no longer appear as current sales.
