-- =============================================================================
-- Recipio — Corrected, Ordered Production Database & Storage Migration
-- Review carefully before running in Supabase Dashboard -> SQL Editor.
--
-- Safety guarantees:
--   * Does NOT drop or recreate any existing tables.
--   * Does NOT delete any existing user data.
--   * Keeps the `receipts` Storage bucket PRIVATE (public = false).
--   * Fixes `receipts` 1:many cardinality, FK defaults, profiles->auth.users link,
--     composite ownership constraints, RLS policies, indexes, and triggers.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- PHASE 1: Fix `receipts` Cardinality (Remove Incorrect Unique Constraint)
-- -----------------------------------------------------------------------------
-- Drop any single-column UNIQUE constraint on `receipts.user_id`
-- (e.g. `receipts_user_id_key`) while preserving `receipts_pkey` and all other constraints.
DO $$
DECLARE
  con_name text;
BEGIN
  FOR con_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
    WHERE n.nspname = 'public'
      AND t.relname = 'receipts'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND a.attname = 'user_id'
  LOOP
    EXECUTE format('ALTER TABLE public.receipts DROP CONSTRAINT %I;', con_name);
    RAISE NOTICE 'Dropped single-column unique constraint % on public.receipts(user_id)', con_name;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- PHASE 2: Remove Incorrect UUID Defaults on Foreign-Key Columns
-- -----------------------------------------------------------------------------
-- Foreign-key columns must NEVER default to `gen_random_uuid()`.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT table_name, column_name, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'profiles' AND column_name = 'id')
        OR column_name IN (
          'user_id',
          'receipt_id',
          'receipt_item_id',
          'warranty_id',
          'return_policy_id',
          'reminder_id',
          'category_id'
        )
      )
      AND column_default IS NOT NULL
      AND (
        column_default ILIKE '%gen_random_uuid%'
        OR column_default ILIKE '%uuid_generate_v4%'
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN %I DROP DEFAULT;',
      rec.table_name, rec.column_name
    );
    RAISE NOTICE 'Dropped invalid UUID default (%) on %.%',
      rec.column_default, rec.table_name, rec.column_name;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- PHASE 3: Link `profiles.id` to `auth.users(id)` & Auto-Create Profile Trigger
-- -----------------------------------------------------------------------------
-- Add FK from `profiles(id)` -> `auth.users(id)` ON DELETE CASCADE only if no orphan profiles exist.
DO $$
DECLARE
  orphan_count integer;
BEGIN
  SELECT COUNT(*) INTO orphan_count
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE u.id IS NULL;

  IF orphan_count > 0 THEN
    RAISE EXCEPTION
      'Cannot add FK on profiles(id) -> auth.users(id): % orphan profile row(s) found. Resolve them first.',
      orphan_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'profiles'
      AND c.contype = 'f'
      AND c.conname = 'profiles_id_fkey'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_id_fkey
      FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Automatically create a `profiles` row whenever a new user signs up in `auth.users`
-- (essential when email confirmation is enabled and the client has no session yet).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1))
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- PHASE 4: Enforce Cross-Table Ownership Consistency (Composite Foreign Keys)
-- -----------------------------------------------------------------------------
-- Ensure parent tables have a unique index on `(id, user_id)` to support composite FKs.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'receipts_id_user_id_key'
  ) THEN
    ALTER TABLE public.receipts ADD CONSTRAINT receipts_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'receipt_items_id_user_id_key'
  ) THEN
    ALTER TABLE public.receipt_items ADD CONSTRAINT receipt_items_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'warranties_id_user_id_key'
  ) THEN
    ALTER TABLE public.warranties ADD CONSTRAINT warranties_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'return_policies_id_user_id_key'
  ) THEN
    ALTER TABLE public.return_policies ADD CONSTRAINT return_policies_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reminders_id_user_id_key'
  ) THEN
    ALTER TABLE public.reminders ADD CONSTRAINT reminders_id_user_id_key UNIQUE (id, user_id);
  END IF;
END $$;

-- Add composite ownership FKs only if not already present (prevents linking to another user's parent rows).
DO $$
BEGIN
  -- receipt_items -> receipts
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipt_items_receipt_user_fkey') THEN
    ALTER TABLE public.receipt_items
      ADD CONSTRAINT receipt_items_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  -- warranties -> receipts
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warranties_receipt_user_fkey') THEN
    ALTER TABLE public.warranties
      ADD CONSTRAINT warranties_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  -- warranties -> receipt_items (nullable FK: PG 15+ column-specific SET NULL preserves user_id)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warranties_item_user_fkey') THEN
    ALTER TABLE public.warranties
      ADD CONSTRAINT warranties_item_user_fkey
      FOREIGN KEY (receipt_item_id, user_id) REFERENCES public.receipt_items(id, user_id)
      ON DELETE SET NULL (receipt_item_id);
  END IF;

  -- return_policies -> receipts
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'return_policies_receipt_user_fkey') THEN
    ALTER TABLE public.return_policies
      ADD CONSTRAINT return_policies_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  -- return_policies -> receipt_items (nullable FK)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'return_policies_item_user_fkey') THEN
    ALTER TABLE public.return_policies
      ADD CONSTRAINT return_policies_item_user_fkey
      FOREIGN KEY (receipt_item_id, user_id) REFERENCES public.receipt_items(id, user_id)
      ON DELETE SET NULL (receipt_item_id);
  END IF;

  -- reminders -> receipts
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reminders_receipt_user_fkey') THEN
    ALTER TABLE public.reminders
      ADD CONSTRAINT reminders_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  -- reminders -> warranties (nullable FK)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reminders_warranty_user_fkey') THEN
    ALTER TABLE public.reminders
      ADD CONSTRAINT reminders_warranty_user_fkey
      FOREIGN KEY (warranty_id, user_id) REFERENCES public.warranties(id, user_id)
      ON DELETE SET NULL (warranty_id);
  END IF;

  -- reminders -> return_policies (nullable FK)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reminders_return_policy_user_fkey') THEN
    ALTER TABLE public.reminders
      ADD CONSTRAINT reminders_return_policy_user_fkey
      FOREIGN KEY (return_policy_id, user_id) REFERENCES public.return_policies(id, user_id)
      ON DELETE SET NULL (return_policy_id);
  END IF;

  -- notifications -> reminders (nullable FK)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_reminder_user_fkey') THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_reminder_user_fkey
      FOREIGN KEY (reminder_id, user_id) REFERENCES public.reminders(id, user_id)
      ON DELETE SET NULL (reminder_id);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- PHASE 5: Private Storage Bucket (`receipts`) & User-Scoped Storage RLS
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'receipts',
  'receipts',
  false,
  26214400, -- 25 MB
  ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];

DROP POLICY IF EXISTS "Users can upload own receipt files" ON storage.objects;
CREATE POLICY "Users can upload own receipt files"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Users can view own receipt files" ON storage.objects;
CREATE POLICY "Users can view own receipt files"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Users can update own receipt files" ON storage.objects;
CREATE POLICY "Users can update own receipt files"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Users can delete own receipt files" ON storage.objects;
CREATE POLICY "Users can delete own receipt files"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- -----------------------------------------------------------------------------
-- PHASE 6: Enable RLS & Configure Policies on All 9 Application Tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warranties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- profiles (PK `id` = auth.uid())
DROP POLICY IF EXISTS "Users manage own profile" ON public.profiles;
CREATE POLICY "Users manage own profile"
ON public.profiles FOR ALL TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- user_settings
DROP POLICY IF EXISTS "Users manage own settings" ON public.user_settings;
CREATE POLICY "Users manage own settings"
ON public.user_settings FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- categories (global defaults where user_id IS NULL are read-only; users manage own only)
DROP POLICY IF EXISTS "Users read default and own categories" ON public.categories;
CREATE POLICY "Users read default and own categories"
ON public.categories FOR SELECT TO authenticated
USING (user_id IS NULL OR auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own categories" ON public.categories;
CREATE POLICY "Users insert own categories"
ON public.categories FOR INSERT TO authenticated
WITH CHECK (user_id IS NOT NULL AND auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own categories" ON public.categories;
CREATE POLICY "Users update own categories"
ON public.categories FOR UPDATE TO authenticated
USING (user_id IS NOT NULL AND auth.uid() = user_id)
WITH CHECK (user_id IS NOT NULL AND auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own categories" ON public.categories;
CREATE POLICY "Users delete own categories"
ON public.categories FOR DELETE TO authenticated
USING (user_id IS NOT NULL AND auth.uid() = user_id);

-- receipts
DROP POLICY IF EXISTS "Users manage own receipts" ON public.receipts;
CREATE POLICY "Users manage own receipts"
ON public.receipts FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- receipt_items
DROP POLICY IF EXISTS "Users manage own receipt_items" ON public.receipt_items;
CREATE POLICY "Users manage own receipt_items"
ON public.receipt_items FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- warranties
DROP POLICY IF EXISTS "Users manage own warranties" ON public.warranties;
CREATE POLICY "Users manage own warranties"
ON public.warranties FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- return_policies
DROP POLICY IF EXISTS "Users manage own return_policies" ON public.return_policies;
CREATE POLICY "Users manage own return_policies"
ON public.return_policies FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- reminders
DROP POLICY IF EXISTS "Users manage own reminders" ON public.reminders;
CREATE POLICY "Users manage own reminders"
ON public.reminders FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- notifications
DROP POLICY IF EXISTS "Users manage own notifications" ON public.notifications;
CREATE POLICY "Users manage own notifications"
ON public.notifications FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- PHASE 7: Performance Indexes & `updated_at` Triggers
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_receipts_user_date ON public.receipts(user_id, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_receipt_items_receipt ON public.receipt_items(receipt_id);
CREATE INDEX IF NOT EXISTS idx_receipt_items_user ON public.receipt_items(user_id);
CREATE INDEX IF NOT EXISTS idx_warranties_receipt ON public.warranties(receipt_id);
CREATE INDEX IF NOT EXISTS idx_warranties_user_end ON public.warranties(user_id, end_date);
CREATE INDEX IF NOT EXISTS idx_return_policies_receipt ON public.return_policies(receipt_id);
CREATE INDEX IF NOT EXISTS idx_return_policies_user_deadline ON public.return_policies(user_id, return_deadline);
CREATE INDEX IF NOT EXISTS idx_reminders_user_scheduled ON public.reminders(user_id, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON public.notifications(user_id, is_read);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['profiles', 'user_settings', 'receipts', 'warranties', 'return_policies', 'reminders']
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'updated_at'
    ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;
