-- =============================================================================
-- Recipio — Final Production Database & Storage Migration
-- Prerequisite: Run `supabase/preflight_check.sql` FIRST and verify 0 data issues.
--
-- Safety guarantees:
--   * Wrapped in a single transaction (BEGIN ... COMMIT) so any error rolls back cleanly.
--   * Does NOT drop or recreate any tables.
--   * Does NOT delete or modify existing valid user data.
--   * Keeps the `receipts` Storage bucket PRIVATE (public = false).
--   * Scoped strictly to the 9 Recipio tables and `receipts` Storage policies.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- PHASE 1: Fix `receipts` Cardinality (Drop Only Single-Column Unique on user_id)
-- -----------------------------------------------------------------------------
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
-- PHASE 2: Remove Invalid UUID Defaults (Strictly Scoped to the 9 Recipio Tables)
-- -----------------------------------------------------------------------------
-- Keeps `gen_random_uuid()` on surrogate PK `id` columns.
-- Removes `gen_random_uuid()` / `uuid_generate_v4()` ONLY from `profiles.id`
-- and foreign-key columns (`user_id`, `receipt_id`, `receipt_item_id`,
-- `warranty_id`, `return_policy_id`, `reminder_id`, `category_id`).
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT table_name, column_name, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN (
        'profiles',
        'user_settings',
        'categories',
        'receipts',
        'receipt_items',
        'warranties',
        'return_policies',
        'reminders',
        'notifications'
      )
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
    RAISE NOTICE 'Dropped invalid UUID default (%) on public.%.%',
      rec.column_default, rec.table_name, rec.column_name;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- PHASE 3: Link `profiles.id` to `auth.users(id)` & Safe Signup Trigger
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  orphan_count integer;
  required_not_null_cols text;
BEGIN
  -- 3a. Verify zero orphan profiles exist before adding FK
  SELECT COUNT(*) INTO orphan_count
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE u.id IS NULL;

  IF orphan_count > 0 THEN
    RAISE EXCEPTION
      'Migration aborted: % orphan row(s) in public.profiles have no matching auth.users(id).',
      orphan_count;
  END IF;

  -- 3b. Verify `profiles` does not have unexpected NOT NULL columns without defaults
  --     other than `id` and `full_name` (which our trigger provides).
  SELECT string_agg(column_name, ', ') INTO required_not_null_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'profiles'
    AND is_nullable = 'NO'
    AND column_default IS NULL
    AND column_name NOT IN ('id', 'full_name');

  IF required_not_null_cols IS NOT NULL THEN
    RAISE EXCEPTION
      'Migration aborted: public.profiles has additional NOT NULL column(s) without defaults: %. Update handle_new_user() first.',
      required_not_null_cols;
  END IF;

  -- 3c. Add FK profiles(id) -> auth.users(id) ON DELETE CASCADE if absent
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'profiles'
      AND c.contype = 'f'
      AND c.conrelid = 'public.profiles'::regclass
      AND c.confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_id_fkey
      FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Non-blocking signup trigger: if profile insert fails for any reason, it logs a warning
-- instead of aborting `auth.users` registration.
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
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'Recipio User'
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user() skipped profile creation for %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

-- Only create `on_auth_user_created` if no trigger already calls `handle_new_user`
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger trg
    JOIN pg_class tbl ON tbl.oid = trg.tgrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = 'auth'
      AND tbl.relname = 'users'
      AND NOT trg.tgisinternal
      AND trg.tgname = 'on_auth_user_created'
  ) THEN
    CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- PHASE 4: Replace Conflicting Single-Column FKs with Composite Ownership FKs
-- -----------------------------------------------------------------------------
-- 4a. Add `(id, user_id)` unique keys on parent tables (required target for composite FKs)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.receipts'::regclass AND conname = 'receipts_id_user_id_key'
  ) THEN
    ALTER TABLE public.receipts ADD CONSTRAINT receipts_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.receipt_items'::regclass AND conname = 'receipt_items_id_user_id_key'
  ) THEN
    ALTER TABLE public.receipt_items ADD CONSTRAINT receipt_items_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.warranties'::regclass AND conname = 'warranties_id_user_id_key'
  ) THEN
    ALTER TABLE public.warranties ADD CONSTRAINT warranties_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.return_policies'::regclass AND conname = 'return_policies_id_user_id_key'
  ) THEN
    ALTER TABLE public.return_policies ADD CONSTRAINT return_policies_id_user_id_key UNIQUE (id, user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.reminders'::regclass AND conname = 'reminders_id_user_id_key'
  ) THEN
    ALTER TABLE public.reminders ADD CONSTRAINT reminders_id_user_id_key UNIQUE (id, user_id);
  END IF;
END $$;

-- 4b. Drop redundant/conflicting single-column FKs for the exact child->parent pairs
--     we are upgrading to composite `(fk_col, user_id)` FKs, then add composite FKs.
--     Delete rules:
--       * Deleting a receipt cascades to receipt_items, warranties, return_policies, reminders.
--       * Deleting an individual receipt_item sets warranties.receipt_item_id and
--         return_policies.receipt_item_id to NULL (does NOT delete the receipt or warranty/return).
--       * Deleting a warranty/return_policy/reminder sets child nullable FK to NULL.
DO $$
DECLARE
  fk_rec record;
  pair record;
BEGIN
  FOR pair IN
    SELECT * FROM (VALUES
      ('receipt_items',   'receipt_id',       'receipts'),
      ('warranties',      'receipt_id',       'receipts'),
      ('warranties',      'receipt_item_id',  'receipt_items'),
      ('return_policies', 'receipt_id',       'receipts'),
      ('return_policies', 'receipt_item_id',  'receipt_items'),
      ('reminders',       'receipt_id',       'receipts'),
      ('reminders',       'warranty_id',      'warranties'),
      ('reminders',       'return_policy_id', 'return_policies'),
      ('notifications',   'reminder_id',      'reminders')
    ) AS t(child_tbl, child_col, parent_tbl)
  LOOP
    FOR fk_rec IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class ct ON ct.oid = c.conrelid
      JOIN pg_namespace cn ON cn.oid = ct.relnamespace
      JOIN pg_class pt ON pt.oid = c.confrelid
      JOIN pg_namespace pn ON pn.oid = pt.relnamespace
      JOIN pg_attribute a ON a.attrelid = ct.oid AND a.attnum = c.conkey[1]
      WHERE cn.nspname = 'public'
        AND ct.relname = pair.child_tbl
        AND pn.nspname = 'public'
        AND pt.relname = pair.parent_tbl
        AND c.contype = 'f'
        AND array_length(c.conkey, 1) = 1
        AND a.attname = pair.child_col
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I;', pair.child_tbl, fk_rec.conname);
      RAISE NOTICE 'Replaced single-column FK % on %.%', fk_rec.conname, pair.child_tbl, pair.child_col;
    END LOOP;
  END LOOP;
END $$;

-- 4c. Add composite ownership FKs (preserves user_id NOT NULL on SET NULL)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receipt_items_receipt_user_fkey') THEN
    ALTER TABLE public.receipt_items
      ADD CONSTRAINT receipt_items_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warranties_receipt_user_fkey') THEN
    ALTER TABLE public.warranties
      ADD CONSTRAINT warranties_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warranties_item_user_fkey') THEN
    ALTER TABLE public.warranties
      ADD CONSTRAINT warranties_item_user_fkey
      FOREIGN KEY (receipt_item_id, user_id) REFERENCES public.receipt_items(id, user_id)
      ON DELETE SET NULL (receipt_item_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'return_policies_receipt_user_fkey') THEN
    ALTER TABLE public.return_policies
      ADD CONSTRAINT return_policies_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'return_policies_item_user_fkey') THEN
    ALTER TABLE public.return_policies
      ADD CONSTRAINT return_policies_item_user_fkey
      FOREIGN KEY (receipt_item_id, user_id) REFERENCES public.receipt_items(id, user_id)
      ON DELETE SET NULL (receipt_item_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reminders_receipt_user_fkey') THEN
    ALTER TABLE public.reminders
      ADD CONSTRAINT reminders_receipt_user_fkey
      FOREIGN KEY (receipt_id, user_id) REFERENCES public.receipts(id, user_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reminders_warranty_user_fkey') THEN
    ALTER TABLE public.reminders
      ADD CONSTRAINT reminders_warranty_user_fkey
      FOREIGN KEY (warranty_id, user_id) REFERENCES public.warranties(id, user_id)
      ON DELETE SET NULL (warranty_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reminders_return_policy_user_fkey') THEN
    ALTER TABLE public.reminders
      ADD CONSTRAINT reminders_return_policy_user_fkey
      FOREIGN KEY (return_policy_id, user_id) REFERENCES public.return_policies(id, user_id)
      ON DELETE SET NULL (return_policy_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_reminder_user_fkey') THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_reminder_user_fkey
      FOREIGN KEY (reminder_id, user_id) REFERENCES public.reminders(id, user_id)
      ON DELETE SET NULL (reminder_id);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- PHASE 5: Private Storage Bucket (`receipts`) & Clean Storage RLS Replacement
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

-- Drop older permissive policies on `storage.objects` that reference the `receipts` bucket
-- (without touching policies scoped to other buckets).
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        COALESCE(qual, '') ILIKE '%receipts%'
        OR COALESCE(with_check, '') ILIKE '%receipts%'
        OR policyname IN (
          'Users can upload own receipt files',
          'Users can view own receipt files',
          'Users can update own receipt files',
          'Users can delete own receipt files'
        )
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects;', pol.policyname);
    RAISE NOTICE 'Replaced storage.objects policy: %', pol.policyname;
  END LOOP;
END $$;

CREATE POLICY "Users can upload own receipt files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "Users can view own receipt files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "Users can update own receipt files"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

CREATE POLICY "Users can delete own receipt files"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'receipts'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- -----------------------------------------------------------------------------
-- PHASE 6: Cleanly Replace ALL RLS Policies on the 9 Recipio Tables
-- -----------------------------------------------------------------------------
-- Dropping ALL existing policies on the 9 Recipio tables prevents older
-- permissive policies (combined with OR) from granting broader access.
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles',
        'user_settings',
        'categories',
        'receipts',
        'receipt_items',
        'warranties',
        'return_policies',
        'reminders',
        'notifications'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, pol.tablename);
    RAISE NOTICE 'Dropped existing policy % on public.%', pol.policyname, pol.tablename;
  END LOOP;
END $$;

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
CREATE POLICY "Users manage own profile"
ON public.profiles FOR ALL TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- user_settings
CREATE POLICY "Users manage own settings"
ON public.user_settings FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- categories (global defaults where user_id IS NULL are read-only; users manage own only)
CREATE POLICY "Users read default and own categories"
ON public.categories FOR SELECT TO authenticated
USING (user_id IS NULL OR auth.uid() = user_id);

CREATE POLICY "Users insert own categories"
ON public.categories FOR INSERT TO authenticated
WITH CHECK (user_id IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users update own categories"
ON public.categories FOR UPDATE TO authenticated
USING (user_id IS NOT NULL AND auth.uid() = user_id)
WITH CHECK (user_id IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users delete own categories"
ON public.categories FOR DELETE TO authenticated
USING (user_id IS NOT NULL AND auth.uid() = user_id);

-- receipts
CREATE POLICY "Users manage own receipts"
ON public.receipts FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- receipt_items
CREATE POLICY "Users manage own receipt_items"
ON public.receipt_items FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- warranties
CREATE POLICY "Users manage own warranties"
ON public.warranties FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- return_policies
CREATE POLICY "Users manage own return_policies"
ON public.return_policies FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- reminders
CREATE POLICY "Users manage own reminders"
ON public.reminders FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- notifications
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

COMMIT;
