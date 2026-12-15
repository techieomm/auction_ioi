-- ============================================================
-- College Premier League - 02_rls.sql
-- Run this SECOND in Supabase SQL Editor.
-- Grants minimum required table privileges and enables RLS on
-- EVERY table and storage bucket.
-- ============================================================

-- Helper: returns true if the logged-in user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- Helper: returns the logged-in owner's assigned team_id
CREATE OR REPLACE FUNCTION public.my_team_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT team_id
  FROM public.profiles
  WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.my_team_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_team_id() TO authenticated;

-- Schema & table-level privileges (RLS policies still filter every row)
GRANT USAGE ON SCHEMA public TO anon, authenticated;

REVOKE ALL ON public.auction_settings, public.teams, public.players, public.player_contacts,
  public.auction_state, public.bids, public.auction_logs, public.profiles FROM anon, authenticated;

GRANT SELECT ON public.auction_settings TO anon, authenticated;
GRANT SELECT ON public.teams TO anon, authenticated;
GRANT SELECT ON public.players TO anon, authenticated;
GRANT SELECT ON public.auction_state TO anon, authenticated;
GRANT SELECT ON public.bids TO anon, authenticated;
GRANT SELECT ON public.auction_logs TO anon, authenticated;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT ON public.player_contacts TO authenticated;

-- Enable RLS on ALL tables
ALTER TABLE public.auction_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_logs ENABLE ROW LEVEL SECURITY;

-- 1. auction_settings: readable by everyone, modified only by admin RPCs
DROP POLICY IF EXISTS "auction_settings_select_all" ON public.auction_settings;
CREATE POLICY "auction_settings_select_all"
ON public.auction_settings FOR SELECT
TO anon, authenticated
USING (true);

-- 2. teams: readable by everyone, modified only by admin RPCs
DROP POLICY IF EXISTS "teams_select_all" ON public.teams;
CREATE POLICY "teams_select_all"
ON public.teams FOR SELECT
TO anon, authenticated
USING (true);

-- 3. profiles: users can read their own profile; admins can read & manage all profiles
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
ON public.profiles FOR SELECT
TO authenticated
USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_admin_only" ON public.profiles;
CREATE POLICY "profiles_update_admin_only"
ON public.profiles FOR UPDATE
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 4. players: public & owners only see approved players; admins see all (pending/rejected too)
DROP POLICY IF EXISTS "players_select_approved_or_admin" ON public.players;
CREATE POLICY "players_select_approved_or_admin"
ON public.players FOR SELECT
TO anon, authenticated
USING (approval_status = 'approved' OR public.is_admin());

-- 5. player_contacts: STRICTLY admin-only (phone numbers hidden from everyone else)
DROP POLICY IF EXISTS "player_contacts_select_admin_only" ON public.player_contacts;
CREATE POLICY "player_contacts_select_admin_only"
ON public.player_contacts FOR SELECT
TO authenticated
USING (public.is_admin());

-- 6. auction_state: readable by everyone, modified ONLY via SECURITY DEFINER RPCs
DROP POLICY IF EXISTS "auction_state_select_all" ON public.auction_state;
CREATE POLICY "auction_state_select_all"
ON public.auction_state FOR SELECT
TO anon, authenticated
USING (true);

-- 7. bids: readable by everyone, inserted/updated ONLY via SECURITY DEFINER RPCs
DROP POLICY IF EXISTS "bids_select_all" ON public.bids;
CREATE POLICY "bids_select_all"
ON public.bids FOR SELECT
TO anon, authenticated
USING (true);

-- 8. auction_logs: readable by everyone, modified ONLY via RPCs
DROP POLICY IF EXISTS "auction_logs_select_all" ON public.auction_logs;
CREATE POLICY "auction_logs_select_all"
ON public.auction_logs FOR SELECT
TO anon, authenticated
USING (true);

-- 9. Storage RLS for 'player-photos' bucket
DROP POLICY IF EXISTS "player_photos_public_read" ON storage.objects;
CREATE POLICY "player_photos_public_read"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'player-photos');

DROP POLICY IF EXISTS "player_photos_public_upload" ON storage.objects;
CREATE POLICY "player_photos_public_upload"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (
  bucket_id = 'player-photos'
  AND (storage.foldername(name))[1] = 'registrations'
);

DROP POLICY IF EXISTS "player_photos_admin_update" ON storage.objects;
CREATE POLICY "player_photos_admin_update"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'player-photos' AND public.is_admin())
WITH CHECK (bucket_id = 'player-photos' AND public.is_admin());

DROP POLICY IF EXISTS "player_photos_admin_delete" ON storage.objects;
CREATE POLICY "player_photos_admin_delete"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'player-photos' AND public.is_admin());
