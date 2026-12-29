-- =============================================================================
-- Recipio — Read-Only Preflight Compatibility & Schema Inspection Script
-- Run this FIRST in Supabase Dashboard -> SQL Editor BEFORE running final_migration.sql.
--
-- This script makes ZERO modifications (SELECT queries only).
-- Review every result set before applying the production migration.
-- =============================================================================

-- 1. Inspect ALL existing RLS policies on the 9 Recipio tables + storage.objects
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual AS using_expression,
  with_check AS with_check_expression
FROM pg_policies
WHERE (
  schemaname = 'public'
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
)
OR (schemaname = 'storage' AND tablename = 'objects')
ORDER BY schemaname, tablename, policyname;

-- 2. Inspect RLS enabled status on the 9 Recipio tables
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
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
ORDER BY c.relname;

-- 3. Inspect ALL existing constraints (PK, UNIQUE, FK, CHECK) & ON DELETE actions
SELECT
  tc.relname AS table_name,
  con.conname AS constraint_name,
  CASE con.contype
    WHEN 'p' THEN 'PRIMARY KEY'
    WHEN 'u' THEN 'UNIQUE'
    WHEN 'f' THEN 'FOREIGN KEY'
    WHEN 'c' THEN 'CHECK'
    ELSE con.contype::text
  END AS constraint_type,
  pg_get_constraintdef(con.oid) AS definition,
  CASE con.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
    ELSE NULL
  END AS on_delete_action
FROM pg_constraint con
JOIN pg_class tc ON tc.oid = con.conrelid
JOIN pg_namespace tn ON tn.oid = tc.relnamespace
WHERE tn.nspname = 'public'
  AND tc.relname IN (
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
ORDER BY tc.relname, con.contype, con.conname;

-- 4. Inspect column nullability and defaults on `profiles` and FK columns of the 9 tables
SELECT
  table_name,
  column_name,
  data_type,
  is_nullable,
  column_default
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
ORDER BY table_name, ordinal_position;

-- 5. Inspect existing triggers on `auth.users` and the 9 Recipio tables
SELECT
  event_object_schema,
  event_object_table,
  trigger_name,
  action_timing,
  event_manipulation,
  action_statement
FROM information_schema.triggers
WHERE (event_object_schema = 'auth' AND event_object_table = 'users')
   OR (
     event_object_schema = 'public'
     AND event_object_table IN (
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
   )
ORDER BY event_object_schema, event_object_table, trigger_name;

-- 6. Inspect `receipts` Storage bucket configuration
SELECT id, name, public, file_size_limit, allowed_mime_types, created_at
FROM storage.buckets
WHERE id = 'receipts';

-- 7. Data compatibility checks (must return 0 rows before running final_migration.sql)
-- 7a. Orphan profiles (profiles.id not in auth.users)
SELECT 'orphan_profile' AS issue, p.id::text AS record_id, p.full_name AS detail
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.id
WHERE u.id IS NULL;

-- 7b. NULL user_id on user-owned tables (excluding global categories where user_id IS NULL is valid)
SELECT 'null_user_id_receipts' AS issue, id::text AS record_id, merchant_name AS detail
FROM public.receipts WHERE user_id IS NULL
UNION ALL
SELECT 'null_user_id_receipt_items', id::text, product_name
FROM public.receipt_items WHERE user_id IS NULL
UNION ALL
SELECT 'null_user_id_warranties', id::text, COALESCE(warranty_name, '')
FROM public.warranties WHERE user_id IS NULL
UNION ALL
SELECT 'null_user_id_return_policies', id::text, COALESCE(status, '')
FROM public.return_policies WHERE user_id IS NULL
UNION ALL
SELECT 'null_user_id_reminders', id::text, title
FROM public.reminders WHERE user_id IS NULL
UNION ALL
SELECT 'null_user_id_notifications', id::text, title
FROM public.notifications WHERE user_id IS NULL;

-- 7c. Orphaned child records or user_id mismatches between parent and child tables
SELECT 'receipt_items_mismatch_or_orphan' AS issue, ri.id::text AS record_id,
       format('ri.user_id=%s, r.user_id=%s', ri.user_id, r.user_id) AS detail
FROM public.receipt_items ri
LEFT JOIN public.receipts r ON r.id = ri.receipt_id
WHERE r.id IS NULL OR ri.user_id IS DISTINCT FROM r.user_id

UNION ALL
SELECT 'warranties_receipt_mismatch', w.id::text,
       format('w.user_id=%s, r.user_id=%s', w.user_id, r.user_id)
FROM public.warranties w
LEFT JOIN public.receipts r ON r.id = w.receipt_id
WHERE r.id IS NULL OR w.user_id IS DISTINCT FROM r.user_id

UNION ALL
SELECT 'warranties_item_mismatch', w.id::text,
       format('w.user_id=%s, ri.user_id=%s', w.user_id, ri.user_id)
FROM public.warranties w
LEFT JOIN public.receipt_items ri ON ri.id = w.receipt_item_id
WHERE w.receipt_item_id IS NOT NULL AND (ri.id IS NULL OR w.user_id IS DISTINCT FROM ri.user_id)

UNION ALL
SELECT 'return_policies_receipt_mismatch', rp.id::text,
       format('rp.user_id=%s, r.user_id=%s', rp.user_id, r.user_id)
FROM public.return_policies rp
LEFT JOIN public.receipts r ON r.id = rp.receipt_id
WHERE r.id IS NULL OR rp.user_id IS DISTINCT FROM r.user_id

UNION ALL
SELECT 'return_policies_item_mismatch', rp.id::text,
       format('rp.user_id=%s, ri.user_id=%s', rp.user_id, ri.user_id)
FROM public.return_policies rp
LEFT JOIN public.receipt_items ri ON ri.id = rp.receipt_item_id
WHERE rp.receipt_item_id IS NOT NULL AND (ri.id IS NULL OR rp.user_id IS DISTINCT FROM ri.user_id)

UNION ALL
SELECT 'reminders_receipt_mismatch', rem.id::text,
       format('rem.user_id=%s, r.user_id=%s', rem.user_id, r.user_id)
FROM public.reminders rem
LEFT JOIN public.receipts r ON r.id = rem.receipt_id
WHERE r.id IS NULL OR rem.user_id IS DISTINCT FROM r.user_id

UNION ALL
SELECT 'reminders_warranty_mismatch', rem.id::text,
       format('rem.user_id=%s, w.user_id=%s', rem.user_id, w.user_id)
FROM public.reminders rem
LEFT JOIN public.warranties w ON w.id = rem.warranty_id
WHERE rem.warranty_id IS NOT NULL AND (w.id IS NULL OR rem.user_id IS DISTINCT FROM w.user_id)

UNION ALL
SELECT 'reminders_return_policy_mismatch', rem.id::text,
       format('rem.user_id=%s, rp.user_id=%s', rem.user_id, rp.user_id)
FROM public.reminders rem
LEFT JOIN public.return_policies rp ON rp.id = rem.return_policy_id
WHERE rem.return_policy_id IS NOT NULL AND (rp.id IS NULL OR rem.user_id IS DISTINCT FROM rp.user_id)

UNION ALL
SELECT 'notifications_reminder_mismatch', n.id::text,
       format('n.user_id=%s, rem.user_id=%s', n.user_id, rem.user_id)
FROM public.notifications n
LEFT JOIN public.reminders rem ON rem.id = n.reminder_id
WHERE n.reminder_id IS NOT NULL AND (rem.id IS NULL OR n.user_id IS DISTINCT FROM rem.user_id);
