-- Unimous v1: Remove verification & auto-grant T1 entitlement
-- Replaces handle_new_user() trigger function so it unconditionally assigns trust_tier 'T1' and age_confirmed_at = now().

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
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
    COALESCE(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
    timezone('utc'::text, now()),
    timezone('utc'::text, now()),
    'ACTIVE',
    'T1',
    'FREE',
    0,
    timezone('utc'::text, now()),
    timezone('utc'::text, now()),
    new.raw_user_meta_data->>'device_hash',
    new.raw_user_meta_data->>'signup_ip_hash'
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name),
    trust_tier = 'T1',
    age_confirmed_at = COALESCE(public.profiles.age_confirmed_at, timezone('utc'::text, now())),
    last_active_at = timezone('utc'::text, now());

  RETURN new;
END;
$$;

-- Ensure trigger is active
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
