# College Premier League — Deployment, Mock Auction Checklist & Event-Day Backup Plan

---

## 1. Free Deployment on Vercel (Step-by-Step)

1. **Create a GitHub repository** (free at [github.com](https://github.com)):
   - Click **New repository**, name it `college-premier-league-auction`, and create it.
   - Inside `/Users/ommlenka/Downloads/AUCTION`, run:
     ```bash
     git init
     git add .
     git commit -m "College Premier League Auction v1"
     git branch -M main
     git remote add origin https://github.com/YOUR_USERNAME/college-premier-league-auction.git
     git push -u origin main
     ```
   - *(Note: `.env` is already listed in `.gitignore`, so your private keys are NOT pushed to GitHub.)*
2. **Deploy on Vercel** (free at [vercel.com](https://vercel.com)):
   - Sign in with GitHub → click **Add New... → Project** → select your repository.
   - Framework Preset: **Vite** (auto-detected).
   - Open **Environment Variables** and add:
     - `VITE_SUPABASE_URL` = your Supabase Project URL
     - `VITE_SUPABASE_ANON_KEY` = your Supabase `anon` public key
   - Click **Deploy**.
   - `vercel.json` is already included so refreshing `/admin`, `/team`, `/screen`, `/register`, or `/teams` works cleanly without 404 errors.

---

## 2. How to Test Every Stage Before Event Day

1. **Database & Admin Check**:
   - Ensure `01_schema.sql`, `02_rls.sql`, `03_rpcs.sql`, and `04_seed.sql` ran without errors in Supabase SQL Editor.
   - Sign up on `/login`, run `05_make_admin.sql` with your email, refresh, and confirm you can open `/admin`.
2. **Player Registration & Phone Privacy Check**:
   - Open `/register` in an incognito window (not logged in). Submit a test player with a JPEG/PNG photo under 2 MB.
   - Confirm `/teams` and `/screen` do **not** show that player while `pending`.
   - In `/admin → Players & Approvals`, confirm you **can** see the player's phone number and click **Approve**.
   - Log in as a Team Owner on another browser/incognito window: confirm `/admin` is blocked and phone numbers are never shown.
3. **Excel Import & Export Check**:
   - In `/admin → Excel Import / Export`, click **Download .xlsx Template**, add 3–5 test rows, upload it, and click **Confirm Import**.
4. **Live Bidding & Security Rules Check**:
   - Create/sign in a test Team Owner account on `/login`, then assign it to Team 1 in `/admin → Teams & Budgets`.
   - Open `/screen` on Window A, `/admin` on Window B, and `/team` (logged in as Team 1) on Window C (or your phone).
   - Start a player in `/admin → Live Auction`.
   - Bid from `/team`: verify `/screen` updates immediately, timer resets to 15s, and Team 1's **BID** button disables (`Your team is currently leading!`).
   - Bid for Team 2 from `/admin` (floor bid), then try bidding past Team 1's max safe bid (budget minus minimum squad reserve) — confirm the database rejects it.
   - Test **Pause**, **Resume**, **Undo Last Bid**, **Mark SOLD** (watch gold confetti + SOLD stamp on `/screen`), **Undo Last Sale/Unsold**, and **Re-auction Unsold**.
   - Click **Export Results (.xlsx)** in `/admin` and verify every team sheet downloads cleanly.
   - Finally, run **Reset Auction** (typing `RESET AUCTION`) before the real event!

---

## 3. Mock Auction Checklist (Run 1–2 Days Before Event)

- [ ] Confirm all 8 team names, short codes, colors, and starting budgets (`100,000 Pts`) in `/admin → Teams & Budgets`.
- [ ] Confirm tournament rules in `/admin → Settings` (`11–15` squad size, `100` base, `+50` below `500`, `+100` at/above `500`, `30s` initial, `15s` bid reset).
- [ ] Approve all ~120 players and spot-check photos and base prices.
- [ ] Create and assign all 8 Team Owner accounts in `/admin → Teams & Budgets`.
- [ ] Run a 10-player dress rehearsal with all 8 team owners using their actual phones on the venue Wi-Fi.
- [ ] Test the venue projector at `1920×1080` with `/screen` in fullscreen (`F11` / `Cmd+Ctrl+F`) and test audio speakers with **Sound On**.
- [ ] Run **Reset Auction** (`RESET AUCTION`) after the dress rehearsal so all budgets return to `100,000 Pts` and players return to `available`.

---

## 4. Event-Day Backup Plan

| Risk on Event Day | Immediate Action / Fallback |
| :--- | :--- |
| **Owner's phone battery dies or loses Wi-Fi** | Keep **Admin Floor Bidding** enabled in `/admin → Live Auction`. The owner raises a physical paddle/hand and the auctioneer clicks that team's bid button in `/admin` in 1 tap. |
| **Venue Wi-Fi gets congested for owners** | In `/admin → Settings`, switch **Owner Mobile Bidding** to `Disabled` so only the auctioneer's wired/hotspot laptop places bids while `/screen` broadcasts cleanly. |
| **Projector laptop refreshes or disconnects** | `/screen` automatically reloads the live state and database server timer on reconnect or page refresh. Keep a second laptop logged into `/admin` as hot standby. |
| **Accidental click (wrong bid or wrong SOLD)** | Use **Undo Last Bid** during a round, or **Undo Last Sale/Unsold** immediately after confirming a result (automatically refunds the team's purse). |
| **Total internet outage** | Every 20–25 players, click **Export Results (.xlsx)** in `/admin → Excel Import / Export` to save a local Excel snapshot of all squads and remaining purses so you can continue smoothly offline on spreadsheet if ever needed. |
