-- Run inside the Advisory schema after schema.sql (SET search_path).
-- Postgres versions of what the ported TypeScript modules still call in the database.

-- so that "TO_NUMBER(:id)" and "FROM dual" read the same on both databases
CREATE OR REPLACE FUNCTION to_number(v text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$ SELECT v::numeric $$;
CREATE OR REPLACE FUNCTION sys_extract_utc(v timestamptz) RETURNS timestamp LANGUAGE sql STABLE AS $$ SELECT v AT TIME ZONE 'utc' $$;
CREATE OR REPLACE VIEW dual AS SELECT 'X'::text AS dummy;

CREATE OR REPLACE VIEW v_gcode_user_rating AS
SELECT g.ratee_id AS user_id, count(*) AS rating_count, round(avg(g.stars), 1) AS rating_avg
  FROM gcode_ratings g JOIN gcode_bookings b ON b.id = g.booking_id
 WHERE g.ratee_id = b.expert_id
 GROUP BY g.ratee_id;

CREATE OR REPLACE FUNCTION gcode_payments_enabled() RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM gcode_app_secrets
                            WHERE secret_name = 'PAYMENTS_ENABLED' AND upper(btrim(secret_value)) = 'Y') THEN 1 ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION gcode_can_take_paid(p_user_id numeric) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN gcode_payments_enabled() = 1
               AND EXISTS (SELECT 1 FROM gcode_payout_accounts WHERE user_id = p_user_id) THEN 1 ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION gcode_public_slug(p_user_id numeric) RETURNS varchar LANGUAGE plpgsql AS $$
DECLARE
  v_slug text;
  v_base text;
  v_try  text;
BEGIN
  SELECT public_slug INTO v_slug FROM gcode_profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_slug IS NOT NULL THEN RETURN v_slug; END IF;

  SELECT btrim(substr(btrim(regexp_replace(lower(full_name), '[^a-z0-9]+', '-', 'g'), '-'), 1, 40), '-')
    INTO v_base FROM gcode_users WHERE user_id = p_user_id;
  v_base := coalesce(nullif(v_base, ''), 'expert');

  FOR n IN 1 .. 30 LOOP
    v_try := CASE WHEN n = 1 THEN v_base ELSE v_base || '-' || n END;
    BEGIN
      UPDATE gcode_profiles SET public_slug = v_try WHERE user_id = p_user_id AND public_slug IS NULL;
      RETURN v_try;
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END LOOP;
  v_try := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  UPDATE gcode_profiles SET public_slug = v_try WHERE user_id = p_user_id AND public_slug IS NULL;
  RETURN v_try;
END
$$;
