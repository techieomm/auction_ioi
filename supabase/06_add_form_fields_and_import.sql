-- ============================================================
-- College Premier League - 06_add_form_fields_and_import.sql
-- Run this ONCE in Supabase SQL Editor to:
--   1. Add Skill Rating (1-10), Legal Bowling Action (Yes/No/N/A),
--      Marquee flag (false by default), and Email storage.
--   2. Update RPCs so these fields work in /register, /admin,
--      Excel import, and live bidding (/screen, /team).
--   3. Import all 61 unique players from your PDF form.
-- ============================================================

-- 1. Schema updates (safe to re-run)
ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS skill_rating integer CHECK (skill_rating IS NULL OR (skill_rating >= 1 AND skill_rating <= 10)),
  ADD COLUMN IF NOT EXISTS legal_bowling_action text NOT NULL DEFAULT 'N/A' CHECK (legal_bowling_action IN ('Yes', 'No', 'N/A')),
  ADD COLUMN IF NOT EXISTS is_marquee boolean NOT NULL DEFAULT false;

ALTER TABLE public.player_contacts
  ALTER COLUMN phone DROP NOT NULL;

ALTER TABLE public.player_contacts
  ADD COLUMN IF NOT EXISTS email text DEFAULT '';

-- 2. Updated RPC: Public Registration
DROP FUNCTION IF EXISTS public.register_player(text, text, text, text, text, text, text, text);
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
  p_legal_bowling_action text DEFAULT 'N/A'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_player_id uuid;
  v_base_price integer;
  v_action text;
BEGIN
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

  SELECT default_base_price INTO v_base_price FROM public.auction_settings WHERE id = 1;
  v_base_price := COALESCE(v_base_price, 100);

  INSERT INTO public.players (
    full_name, department, year_of_study, role,
    batting_style, bowling_style, photo_url,
    skill_rating, legal_bowling_action, is_marquee,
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

REVOKE ALL ON FUNCTION public.register_player(text, text, text, text, text, text, text, text, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_player(text, text, text, text, text, text, text, text, text, integer, text) TO anon, authenticated;

-- 3. Updated RPC: Admin Save Player
DROP FUNCTION IF EXISTS public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text);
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
  p_is_marquee boolean DEFAULT false
)
RETURNS public.players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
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
      full_name, department, year_of_study, role,
      batting_style, bowling_style, base_price,
      approval_status, auction_status, photo_url,
      skill_rating, legal_bowling_action, is_marquee
    )
    VALUES (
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

REVOKE ALL ON FUNCTION public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text, text, integer, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_player(uuid, text, text, text, text, text, text, integer, text, text, text, text, integer, text, boolean) TO authenticated;

-- 4. New RPC: 1-Click Toggle Marquee Status
CREATE OR REPLACE FUNCTION public.admin_toggle_marquee(
  p_player_id uuid,
  p_is_marquee boolean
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

  UPDATE public.players
  SET is_marquee = COALESCE(p_is_marquee, false)
  WHERE id = p_player_id
  RETURNING * INTO v_player;

  RETURN v_player;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_toggle_marquee(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_toggle_marquee(uuid, boolean) TO authenticated;

-- 5. Updated RPC: Bulk Excel Import (supports skill_rating, legal_bowling_action, is_marquee, email)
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
  v_action text;
  v_rating integer;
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

    v_action := COALESCE(v_item->>'legal_bowling_action', 'N/A');
    IF v_action NOT IN ('Yes', 'No', 'N/A') THEN
      v_action := 'N/A';
    END IF;

    v_rating := NULLIF(COALESCE(v_item->>'skill_rating', ''), '')::integer;
    IF v_rating IS NOT NULL AND (v_rating < 1 OR v_rating > 10) THEN
      v_rating := NULL;
    END IF;

    INSERT INTO public.players (
      full_name, department, year_of_study, role,
      batting_style, bowling_style, base_price,
      skill_rating, legal_bowling_action, is_marquee,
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

REVOKE ALL ON FUNCTION public.admin_import_players(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_import_players(jsonb) TO authenticated;

-- 6. Import all 61 unique players from your registration PDF (skips duplicates if already imported by email)
DO $$
DECLARE
  v_data jsonb := '[
  {
    "full_name": "Utpal Tripathi",
    "department": "PW",
    "year_of_study": "Staff / Mentor",
    "email": "utpal.tripathi@pw.live",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 8,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Piyush Sharma",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "piyush.sharma.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Aditya Kumar",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "aditya.kumar.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 8,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Ansh Pratap Rao",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "ansh.rao.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Krishna Mohan Mishra",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "krishna.mishra.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 8,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Vishnu Kumar Pandey",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "vishnu.pandey.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 10,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Rajnath Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "rajnath.singh.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 2,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Vishal Pal",
    "department": "SOH",
    "year_of_study": "Batch 2025",
    "email": "vishal.pal.soh25@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 8,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Himanshu Maurya",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "himanshu.maurya.sot26@pwioi.com",
    "phone": "",
    "role": "Bowler",
    "batting_style": "Lower-order",
    "bowling_style": "Clean Action",
    "skill_rating": 9,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Shivam Kumar",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "shivam.kumar1.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 10,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Aditya",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "aditya.verma.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 7,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Faizul Kureshi",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "faizul.qureshi.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 8,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Simab Hashmi",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "simab.hashmi.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Krishnakant",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "krishna.kant.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 10,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Prasoon Verma",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "prasoon.verma.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 9,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Anurag Kumar",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "anurag.singh.sot26@gmail.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 8,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Pritydeb Barui",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "pritydeb.barui.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 6,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Siddharth Gupta",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "siddharth.gupta.sot25@gmail.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Nishant Kumar Prajapati",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "nishant.prajapati.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 8,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Vishwash Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "vishwash.singh.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Harsh Vishwakarma",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "harsh.vishwakarma.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Vineet Yadav",
    "department": "PWIOI",
    "year_of_study": "",
    "email": "vineetyadavy79@gmail.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Aman Kumar Patel",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "aman.patel.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Lokesh Singh Chauhan",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "lokesh.chauhan.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 10,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Raj Pandey",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "raj.pandey.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 8,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Farhan",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "farhan.alam.sot26@gmail.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 9,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Vishal",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "vishal.sot26@gmail.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 10,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Prateek Srivastava",
    "department": "SOH",
    "year_of_study": "Batch 2025",
    "email": "prateek.shrivastav.soh25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Adarsh Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "thakur.singh.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Shobhit Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "shobhit.singh.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Akshat",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "akshat.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Suryang Tiwari",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "suryang.tiwari.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 9,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Atharv Kumar",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "atharv.kumar.sot26@gmail.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 8,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Harsh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "harsh.sot26@pwioi.com",
    "phone": "",
    "role": "Bowler",
    "batting_style": "Lower-order",
    "bowling_style": "Clean Action",
    "skill_rating": 9,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Aman Kumar",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "aman.kumar.sot263@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 7,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Alok Kumar Tiwari",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "alok.tiwari.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 9,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Om Shukla",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "om.shukla.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 10,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Sk Farhanuddin",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "farhan.farhan.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 9,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Devansh Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "devansh.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 9,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Ayush Srivastava",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "ayush.srivastava.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Chandani Chaurasiya",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "chandani.chaurasiya.sot25@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 10,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Rishi Yadav",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "rishi.yadav.sot26@pwioi.com",
    "phone": "",
    "role": "Bowler",
    "batting_style": "Lower-order",
    "bowling_style": "Clean Action",
    "skill_rating": 8,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Harsh Yadav",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "harsh.yadav.sot262@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Utkarsh Kumar Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "utkarsh.singh.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Ritesh Kumar Yadav",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "ritesh.yadav.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 9,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Vijay Maurya",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "vijay.maurya.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 6,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Johnson",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "johnson.yadav.sot25@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 5,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Aayush",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "aaush.singh.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 5,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Omm Prakash",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "omm.lenka.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Raj Baksh Singh",
    "department": "PWIOI",
    "year_of_study": "",
    "email": "rn0873313@gmail.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 9,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Pratham Tripathi",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "pratham.tripathi.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 10,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Md Aman",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "md.aman.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 10,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Ashish Singh",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "asish.singh.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Om Mishra",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "om.mishra.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 6,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Eklavya Gond",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "eklavya.gond.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 6,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Abhitesh Srivastava",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "abitesh.srivastava.sot26@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 10,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Ajitesh Srivastava",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "ajitesh.srivastava.sot262@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Clean Action",
    "skill_rating": 6,
    "legal_bowling_action": "Yes",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Mohd Fahad",
    "department": "SOT",
    "year_of_study": "Batch 2025",
    "email": "mohd.fahad.sot25@pwioi.com",
    "phone": "",
    "role": "All-rounder",
    "batting_style": "Batsman",
    "bowling_style": "Check Action",
    "skill_rating": 5,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Mohit",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "mohit.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 7,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Niladri Nath",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "niladri.nath.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 8,
    "legal_bowling_action": "No",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  },
  {
    "full_name": "Sahadeb Das",
    "department": "SOT",
    "year_of_study": "Batch 2026",
    "email": "sahadeb.das.sot26@pwioi.com",
    "phone": "",
    "role": "Batsman",
    "batting_style": "Batsman",
    "bowling_style": "None",
    "skill_rating": 6,
    "legal_bowling_action": "N/A",
    "base_price": 100,
    "is_marquee": false,
    "approval_status": "approved"
  }
]'::jsonb;
  v_item jsonb;
  v_new_id uuid;
  v_exists boolean;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_data)
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.player_contacts
      WHERE lower(email) = lower(v_item->>'email')
    ) INTO v_exists;

    IF NOT v_exists THEN
      INSERT INTO public.players (
        full_name, department, year_of_study, role,
        batting_style, bowling_style, base_price,
        skill_rating, legal_bowling_action, is_marquee,
        approval_status, auction_status
      )
      VALUES (
        v_item->>'full_name',
        v_item->>'department',
        v_item->>'year_of_study',
        v_item->>'role',
        v_item->>'batting_style',
        v_item->>'bowling_style',
        (v_item->>'base_price')::integer,
        (v_item->>'skill_rating')::integer,
        v_item->>'legal_bowling_action',
        false,
        'approved',
        'available'
      )
      RETURNING id INTO v_new_id;

      INSERT INTO public.player_contacts (player_id, phone, email)
      VALUES (v_new_id, '', v_item->>'email');
    END IF;
  END LOOP;
END $$;

-- Verify imported count:
SELECT count(*) AS total_players,
       count(*) FILTER (WHERE role = 'Batsman') AS batsmen,
       count(*) FILTER (WHERE role = 'All-rounder') AS allrounders,
       count(*) FILTER (WHERE role = 'Bowler') AS bowlers
FROM public.players;
