-- Unimous v1 Phase 1 Auth Schema & Trigger
-- Trigger: Creates profile row with trust_tier T1 (if age confirmed) or T0, plan FREE, password_room_trial_used 0 on auth.users insert.

-- 1. Profiles Table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  email_verified_at TIMESTAMPTZ,
  age_confirmed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'BANNED')),
  trust_tier TEXT NOT NULL DEFAULT 'T0' CHECK (trust_tier IN ('T0', 'T1', 'T2', 'PREMIUM')),
  plan TEXT NOT NULL DEFAULT 'FREE' CHECK (plan IN ('FREE', 'PREMIUM')),
  password_room_trial_used INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  device_hash TEXT,
  signup_ip_hash TEXT
);

-- Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 2. Security Definer Trigger Function on auth.users insert
-- Trigger must NEVER read trust_tier, plan, status, or password_room_trial_used from user metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_age_confirmed BOOLEAN;
BEGIN
  is_age_confirmed := (new.raw_user_meta_data->>'age_confirmed' = 'true');

  INSERT INTO public.profiles (
    id,
    email,
    display_name,
    email_verified_at,
    age_confirmed_at,
    status,
    trust_tier,
    plan,
    password_room_trial_used,
    created_at,
    last_active_at,
    device_hash,
    signup_ip_hash
  )
  VALUES (
    new.id,
    new.email,
    new.raw_user_meta_data->>'display_name',
    new.email_confirmed_at,
    CASE
      WHEN is_age_confirmed THEN timezone('utc'::text, now())
      ELSE NULL
    END,
    'ACTIVE',
    CASE
      WHEN is_age_confirmed THEN 'T1'
      ELSE 'T0'
    END,
    'FREE',
    0,
    timezone('utc'::text, now()),
    timezone('utc'::text, now()),
    new.raw_user_meta_data->>'device_hash',
    new.raw_user_meta_data->>'signup_ip_hash'
  );
  RETURN new;
END;
$$;

-- Drop existing trigger if exists and recreate
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. Row Level Security Policies
-- Users can view their own profile
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile"
  ON public.profiles
  FOR SELECT
  USING (auth.uid() = id);

-- Users can only update safe client fields (e.g. display_name)
-- Users CANNOT update trust_tier, plan, status, password_room_trial_used, email_verified_at, age_confirmed_at, or email
DROP POLICY IF EXISTS "Users can update display_name only" ON public.profiles;
CREATE POLICY "Users can update display_name only"
  ON public.profiles
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND trust_tier = (SELECT p.trust_tier FROM public.profiles p WHERE p.id = auth.uid())
    AND plan = (SELECT p.plan FROM public.profiles p WHERE p.id = auth.uid())
    AND status = (SELECT p.status FROM public.profiles p WHERE p.id = auth.uid())
    AND password_room_trial_used = (SELECT p.password_room_trial_used FROM public.profiles p WHERE p.id = auth.uid())
    AND (age_confirmed_at IS NOT DISTINCT FROM (SELECT p.age_confirmed_at FROM public.profiles p WHERE p.id = auth.uid()))
    AND (email_verified_at IS NOT DISTINCT FROM (SELECT p.email_verified_at FROM public.profiles p WHERE p.id = auth.uid()))
    AND (email = (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()))
  );
