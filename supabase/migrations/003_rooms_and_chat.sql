-- Unimous v1: Rooms, Room Participants & Messages Schema
-- Backed by Supabase with Row Level Security enabled and no public policies (Service Role only)

-- 1. Rooms Table
CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code TEXT NOT NULL UNIQUE,
  creator_id TEXT NOT NULL,
  title TEXT NOT NULL,
  scheduled_at BIGINT NOT NULL,
  active_until BIGINT NOT NULL,
  available_until BIGINT NOT NULL,
  closed_at BIGINT,
  suspended_at BIGINT,
  password_hash TEXT,
  password_version INT NOT NULL DEFAULT 0,
  participant_cap INT NOT NULL DEFAULT 500,
  participant_count INT NOT NULL DEFAULT 0,
  allow_images BOOLEAN NOT NULL DEFAULT true,
  created_at BIGINT NOT NULL,
  purged_at BIGINT
);

CREATE INDEX IF NOT EXISTS idx_rooms_public_code ON public.rooms(public_code);
CREATE INDEX IF NOT EXISTS idx_rooms_creator_id ON public.rooms(creator_id);

-- 2. Room Participants Table
CREATE TABLE IF NOT EXISTS public.room_participants (
  id TEXT PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  anon_number INT NOT NULL,
  password_verified_version INT NOT NULL DEFAULT 0,
  first_joined_at BIGINT NOT NULL,
  banned_at BIGINT,
  image_uploads_count INT NOT NULL DEFAULT 0,
  CONSTRAINT uq_room_user UNIQUE (room_id, user_id),
  CONSTRAINT uq_room_anon UNIQUE (room_id, anon_number)
);

CREATE INDEX IF NOT EXISTS idx_room_participants_room_user ON public.room_participants(room_id, user_id);
CREATE INDEX IF NOT EXISTS idx_room_participants_room_anon ON public.room_participants(room_id, anon_number);

-- 3. Messages Table
CREATE TABLE IF NOT EXISTS public.messages (
  id TEXT PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL,
  anon_number INT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'TEXT' CHECK (type IN ('TEXT', 'IMAGE')),
  image_url TEXT,
  image_size BIGINT,
  created_at BIGINT NOT NULL,
  removed_at BIGINT,
  removed_by TEXT,
  hidden_at BIGINT,
  report_count INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_messages_room_created_id ON public.messages(room_id, created_at, id);

-- 4. Enable Row Level Security with NO policies (browser direct access blocked; accessed strictly via server service-role)
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
