-- Make the shared Supabase Postgres schema (public) work with Advisory, the way
-- Gcode-Events does (Gcode-Events/docs/sql/postgres/01_sync_from_oracle_2026-12-14.sql).
-- Advisory uses the existing tables as they are: user ids are uuid in Postgres, and the
-- app binds them as text, so Oracle reads them as NUMBER and Postgres as uuid.
-- Found by comparing every column of docs/sql/postgres/schema.sql with public on 2026-12-18.
-- All 42 Advisory tables are already there with the same columns. Two problems:
--   1. gcode_reports.reporter_id is bigint; every other user id in public is uuid.
--      The one existing row (104) converts the way the other ids were moved:
--      104 = 0x68 -> 00000000-0000-0000-0000-000000000068.
--   2. The identity sequences were never moved past the copied rows (gcode_bookings
--      would hand out id 41 while ids go up to 402), so inserts hit "duplicate key".
--      Advisory's tables are moved to max(id); a sequence never goes backwards.
--      Events' gcode_event_* tables have the same problem and are left to Events.
-- Nothing else is created: no gcode_app_secrets (settings come from the environment),
-- no to_number/dual/sys_extract_utc shims, no gcode_* functions (now in TypeScript).
--
-- Safe to re-run. Run with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <this file>

BEGIN;

-- 1. gcode_reports.reporter_id: bigint -> uuid -----------------------------------
DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'gcode_reports' AND column_name = 'reporter_id') <> 'uuid' THEN
    DROP VIEW IF EXISTS public.v_gcode_reports_overdue;

    ALTER TABLE public.gcode_reports
      ALTER COLUMN reporter_id TYPE uuid
      USING (regexp_replace(lpad(to_hex(reporter_id), 32, '0'),
                            '^(.{8})(.{4})(.{4})(.{4})(.{12})$', '\1-\2-\3-\4-\5'))::uuid;

    CREATE VIEW public.v_gcode_reports_overdue AS
    SELECT id AS report_id, booking_id, reporter_id, type, note, created_at
      FROM public.gcode_reports r
     WHERE status::text = 'OPEN' AND created_at < (statement_timestamp() - interval '2 days');
  END IF;
END $$;

-- 2. identity sequences of Advisory's tables ---------------------------------------
DO $$
DECLARE
  r record;
  top bigint;
BEGIN
  FOR r IN
    SELECT c.table_name, c.column_name, pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name) AS seq
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.is_identity = 'YES'
       AND c.table_name IN (
         'gcode_bookings','gcode_booking_attendance','gcode_booking_joins','gcode_booking_reasons',
         'gcode_booking_reschedules','gcode_booking_rescues','gcode_coupons','gcode_days_off',
         'gcode_domains','gcode_expert_domains','gcode_fresher_projects','gcode_funding_statuses',
         'gcode_install_log','gcode_institution_details','gcode_institution_types','gcode_ledger',
         'gcode_notifications','gcode_notify_prefs','gcode_password_resets','gcode_payment_events_cf',
         'gcode_payment_orders_cf','gcode_payouts','gcode_payout_accounts','gcode_pending_users',
         'gcode_policy_rules','gcode_profiles','gcode_profile_career','gcode_profile_contacts',
         'gcode_profile_education','gcode_profile_files','gcode_profile_skills','gcode_ratings',
         'gcode_refunds','gcode_reports','gcode_roles','gcode_services','gcode_service_availability',
         'gcode_service_types','gcode_skills','gcode_startup_details','gcode_startup_stages','gcode_users')
  LOOP
    EXECUTE format('SELECT max(%I) FROM public.%I', r.column_name, r.table_name) INTO top;
    IF top IS NOT NULL AND top >= coalesce((SELECT last_value FROM pg_sequences
                                             WHERE schemaname || '.' || sequencename = r.seq), 0) THEN
      PERFORM setval(r.seq, top, true);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- Check: expect uuid, every reporter a known user (0 orphans), and no Advisory sequence behind (0).
SELECT data_type FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'gcode_reports' AND column_name = 'reporter_id';
SELECT count(*) AS orphan_reporters
  FROM public.gcode_reports r LEFT JOIN public.gcode_users u ON u.user_id = r.reporter_id
 WHERE u.user_id IS NULL;
SELECT count(*) AS sequences_behind
  FROM information_schema.columns c
  JOIN pg_sequences s ON s.schemaname || '.' || s.sequencename = pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name)
 WHERE c.table_schema = 'public' AND c.is_identity = 'YES'
   AND c.table_name IN (
         'gcode_bookings','gcode_booking_attendance','gcode_booking_joins','gcode_booking_reasons',
         'gcode_booking_reschedules','gcode_booking_rescues','gcode_coupons','gcode_days_off',
         'gcode_domains','gcode_expert_domains','gcode_fresher_projects','gcode_funding_statuses',
         'gcode_install_log','gcode_institution_details','gcode_institution_types','gcode_ledger',
         'gcode_notifications','gcode_notify_prefs','gcode_password_resets','gcode_payment_events_cf',
         'gcode_payment_orders_cf','gcode_payouts','gcode_payout_accounts','gcode_pending_users',
         'gcode_policy_rules','gcode_profiles','gcode_profile_career','gcode_profile_contacts',
         'gcode_profile_education','gcode_profile_files','gcode_profile_skills','gcode_ratings',
         'gcode_refunds','gcode_reports','gcode_roles','gcode_services','gcode_service_availability',
         'gcode_service_types','gcode_skills','gcode_startup_details','gcode_startup_stages','gcode_users')
   AND (xpath('/row/m/text()', query_to_xml(format('SELECT max(%I) AS m FROM public.%I', c.column_name, c.table_name), false, true, '')))[1]::text::bigint
       > coalesce(s.last_value, 0);
