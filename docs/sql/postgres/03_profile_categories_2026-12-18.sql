-- Five-category profiles (handoff of 2026-12-17). Run once, before deploying the code that uses it.
-- Adds two things and copies old values into the new home; drops nothing. Safe to run again.
BEGIN;

-- Public profile fields that have no column of their own.
ALTER TABLE gcode_profiles ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Account owner, verification and ownership transfer. Never part of a public response.
CREATE TABLE IF NOT EXISTS gcode_profile_private (
  user_id     uuid PRIMARY KEY REFERENCES gcode_users (user_id) ON DELETE CASCADE,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  verification varchar(10) NOT NULL DEFAULT '' CHECK (verification IN ('', 'PENDING', 'VERIFIED', 'REJECTED')),
  transfer_to varchar(254),
  updated_at  timestamp(6) NOT NULL DEFAULT (now() AT TIME ZONE 'utc')
);

-- Profiles a person saved for later.
CREATE TABLE IF NOT EXISTS gcode_bookmarks (
  user_id    uuid NOT NULL REFERENCES gcode_users (user_id) ON DELETE CASCADE,
  target_id  uuid NOT NULL REFERENCES gcode_users (user_id) ON DELETE CASCADE,
  created_at timestamp(6) NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  PRIMARY KEY (user_id, target_id)
);

-- Old business and institution values move into details; values already there win.
INSERT INTO gcode_profiles (user_id)
  SELECT user_id FROM gcode_startup_details UNION SELECT user_id FROM gcode_institution_details
  ON CONFLICT DO NOTHING;

UPDATE gcode_profiles p
   SET details = jsonb_strip_nulls(jsonb_build_object(
         'linkedin', s.linkedin_url, 'domain', s.public_domain, 'stage', st.name, 'industry', d.name)) || p.details
  FROM gcode_startup_details s
  LEFT JOIN gcode_startup_stages st ON st.id = s.stage_id
  LEFT JOIN gcode_domains d ON d.id = s.domain_id
 WHERE s.user_id = p.user_id;

UPDATE gcode_profiles p
   SET details = jsonb_strip_nulls(jsonb_build_object(
         'website', i.website,
         'subcategory', CASE t.name WHEN 'University' THEN 'University' WHEN 'College' THEN 'College'
                                    WHEN 'Research institute' THEN 'Research Institution'
                                    ELSE CASE WHEN t.name IS NOT NULL THEN 'Other Institution' END END)) || p.details
  FROM gcode_institution_details i
  LEFT JOIN gcode_institution_types t ON t.id = i.institution_type_id
 WHERE i.user_id = p.user_id;

-- New upload kinds.
ALTER TABLE gcode_profile_files DROP CONSTRAINT IF EXISTS ck_gpf_kind;
ALTER TABLE gcode_profile_files ADD CONSTRAINT ck_gpf_kind
  CHECK (kind IN ('photo', 'banner', 'logo', 'deck', 'resume', 'brochure', 'proof', 'credential'));

COMMIT;
