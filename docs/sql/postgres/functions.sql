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

-- GCODE_PROFILE_API.RECOMPUTE: how complete a profile is; one that drops below 100% goes off show
CREATE OR REPLACE FUNCTION gcode_recompute(p_user_id numeric) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_role text;
  v_checks boolean[];
  v_pct integer;
  u gcode_users%ROWTYPE;
  p gcode_profiles%ROWTYPE;
  s gcode_startup_details%ROWTYPE;
  i gcode_institution_details%ROWTYPE;
  c gcode_profile_contacts%ROWTYPE;
  v_photo boolean;
  v_skills boolean;
  v_career boolean;
  v_education boolean;
BEGIN
  SELECT CASE r.role_name WHEN 'EXPERT' THEN 'expert' WHEN 'FRESHER' THEN 'intern'
                          WHEN 'STARTUP' THEN 'startup' WHEN 'BUSINESS' THEN 'startup' WHEN 'INSTITUTION' THEN 'institute' END
    INTO v_role FROM gcode_users x JOIN gcode_roles r ON r.role_id = x.role_id WHERE x.user_id = p_user_id;
  IF v_role IS NULL THEN RETURN; END IF;

  INSERT INTO gcode_profiles (user_id) SELECT p_user_id
   WHERE NOT EXISTS (SELECT 1 FROM gcode_profiles WHERE user_id = p_user_id);
  SELECT * INTO u FROM gcode_users WHERE user_id = p_user_id;
  SELECT * INTO p FROM gcode_profiles WHERE user_id = p_user_id;

  v_photo := EXISTS (SELECT 1 FROM gcode_profile_files WHERE user_id = p_user_id AND kind = 'photo');
  v_skills := EXISTS (SELECT 1 FROM gcode_profile_skills WHERE user_id = p_user_id);
  v_career := EXISTS (SELECT 1 FROM gcode_profile_career WHERE user_id = p_user_id AND title IS NOT NULL);
  v_education := EXISTS (SELECT 1 FROM gcode_profile_education WHERE user_id = p_user_id AND institution IS NOT NULL);
  v_checks := ARRAY[u.full_name IS NOT NULL, v_photo];

  IF v_role = 'expert' THEN
    v_checks := v_checks || ARRAY[
      EXISTS (SELECT 1 FROM gcode_expert_domains WHERE user_id = p_user_id),
      p.headline IS NOT NULL, v_skills, p.engagement IS NOT NULL, v_career, v_education,
      u.short_bio IS NOT NULL, p.pitch IS NOT NULL];
    IF p.engagement = 'COMMUNITY' THEN
      v_checks := v_checks || ARRAY[true, true];
    ELSE
      v_checks := v_checks || ARRAY[
        EXISTS (SELECT 1 FROM gcode_services WHERE user_id = p_user_id)
          AND NOT EXISTS (SELECT 1 FROM gcode_services WHERE user_id = p_user_id AND service_type_id IS NULL),
        EXISTS (SELECT 1 FROM gcode_services sv WHERE sv.user_id = p_user_id AND sv.rate_minor IS NOT NULL
                   AND EXISTS (SELECT 1 FROM gcode_service_availability a WHERE a.service_id = sv.id))];
    END IF;
  ELSIF v_role = 'intern' THEN
    v_checks := v_checks || ARRAY[
      p.headline IS NOT NULL, v_skills, u.short_bio IS NOT NULL, p.pitch IS NOT NULL, v_career, v_education,
      EXISTS (SELECT 1 FROM gcode_fresher_projects WHERE user_id = p_user_id AND title IS NOT NULL)];
  ELSIF v_role = 'startup' THEN
    SELECT * INTO s FROM gcode_startup_details WHERE user_id = p_user_id;
    v_checks := v_checks || ARRAY[
      p.pitch IS NOT NULL, s.stage_id IS NOT NULL, s.funding_id IS NOT NULL, s.team_size IS NOT NULL, s.domain_id IS NOT NULL,
      u.location IS NOT NULL, s.linkedin_url IS NOT NULL, s.public_domain IS NOT NULL,
      EXISTS (SELECT 1 FROM gcode_profile_files WHERE user_id = p_user_id AND kind = 'deck'),
      EXISTS (SELECT 1 FROM gcode_profile_contacts WHERE user_id = p_user_id AND name IS NOT NULL)];
  ELSE
    SELECT * INTO i FROM gcode_institution_details WHERE user_id = p_user_id;
    SELECT * INTO c FROM gcode_profile_contacts WHERE user_id = p_user_id ORDER BY sort_order, id LIMIT 1;
    v_checks := v_checks || ARRAY[
      p.display_name IS NOT NULL, i.website IS NOT NULL, i.institution_type_id IS NOT NULL, u.short_bio IS NOT NULL,
      EXISTS (SELECT 1 FROM gcode_profile_files WHERE user_id = p_user_id AND kind = 'banner'),
      EXISTS (SELECT 1 FROM gcode_profile_files WHERE user_id = p_user_id AND kind = 'logo'),
      c.name IS NOT NULL, c.email IS NOT NULL, c.phone IS NOT NULL];
  END IF;

  SELECT round(100.0 * count(*) FILTER (WHERE ok) / count(*)) INTO v_pct FROM unnest(v_checks) AS t(ok);

  UPDATE gcode_profiles
     SET completeness = v_pct,
         published = CASE WHEN v_pct < 100 THEN 'N' ELSE published END,
         published_at = CASE WHEN v_pct < 100 THEN NULL ELSE published_at END,
         updated_at = now()
   WHERE user_id = p_user_id;
  UPDATE gcode_users SET is_profile_complete = CASE WHEN v_pct = 100 THEN 'Y' ELSE 'N' END, updated_at = now()
   WHERE user_id = p_user_id;
END
$$;
