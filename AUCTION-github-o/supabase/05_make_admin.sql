-- ============================================================
-- College Premier League - 05_make_admin.sql
-- Paste and Run this in Supabase Dashboard -> SQL Editor.
-- Confirms the email and promotes the account to Admin.
-- ============================================================

-- 1. Confirm email so login works immediately
UPDATE auth.users
SET email_confirmed_at = COALESCE(email_confirmed_at, now())
WHERE lower(email) = lower('rajputashna2@gmail.com');

-- 2. Ensure profile exists and set role = 'admin'
INSERT INTO public.profiles (id, email, role, team_id)
SELECT id, email, 'admin', NULL
FROM auth.users
WHERE lower(email) = lower('rajputashna2@gmail.com')
ON CONFLICT (id) DO UPDATE
SET role = 'admin', team_id = NULL;

-- 3. Verify (you should see role = 'admin')
SELECT id, email, role, team_id
FROM public.profiles
WHERE lower(email) = lower('rajputashna2@gmail.com');
