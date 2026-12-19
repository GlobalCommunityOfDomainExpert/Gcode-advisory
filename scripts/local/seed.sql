-- LOCAL ONLY. One test account per role, and one published profile per category so the directory and its filters have data.
INSERT INTO gcode_roles (role_name)
  SELECT v FROM (VALUES ('EXPERT'), ('FRESHER'), ('STARTUP'), ('INSTITUTION'), ('INVESTOR'), ('ADMIN')) AS t(v)
   WHERE NOT EXISTS (SELECT 1 FROM gcode_roles r WHERE r.role_name = t.v OR (t.v = 'STARTUP' AND r.role_name = 'BUSINESS'));

WITH people(email, name, role, location) AS (VALUES
  ('expert@local.test', 'Esha Expert', 'EXPERT', 'Pune'),
  ('student@local.test', 'Sam Student', 'FRESHER', 'Delhi'),
  ('business@local.test', 'Bina Business', 'STARTUP', 'Mumbai'),
  ('institute@local.test', 'Indu Registrar', 'INSTITUTION', 'Bengaluru'),
  ('investor@local.test', 'Ira Investor', 'INVESTOR', 'Mumbai'),
  ('new.expert@local.test', 'New Expert', 'EXPERT', NULL),
  ('new.student@local.test', 'New Student', 'FRESHER', NULL),
  ('new.business@local.test', 'New Business', 'STARTUP', NULL),
  ('new.institute@local.test', 'New Institute', 'INSTITUTION', NULL),
  ('new.investor@local.test', 'New Investor', 'INVESTOR', NULL),
  ('admin@local.test', 'Local Admin', 'ADMIN', NULL))
INSERT INTO gcode_users (email, full_name, location, role_id)
SELECT p.email, p.name, p.location, r.role_id FROM people p
  JOIN gcode_roles r ON r.role_name = p.role OR (p.role = 'STARTUP' AND r.role_name = 'BUSINESS');

INSERT INTO gcode_profiles (user_id, headline, pitch, engagement, display_name, details, published, published_at, completeness)
SELECT u.user_id, d.headline, d.pitch, d.engagement, d.display_name, d.details::jsonb, 'Y', now(), 100
  FROM (VALUES
    ('expert@local.test', 'Head of Strategy', 'I help founders plan.', 'COMMUNITY', NULL,
     '{"subcategory":"Business Consultant","years":"12","linkedin":"https://linkedin.com/in/esha"}'),
    ('student@local.test', 'Final-year B.Tech student', 'Looking for a first internship.', NULL, NULL,
     '{"subcategory":"Undergraduate Student","college":"IIT Delhi","course":"Computer Science","lookingFor":["Internship","Mentoring"],"availability":"Within a month"}'),
    ('business@local.test', NULL, 'Payments for small shops.', NULL, NULL,
     '{"subcategory":"Individual Entrepreneur","industry":"Finance","needs":"Pilot customers","stage":"Early revenue","bizCollab":["Funding","Mentoring"]}'),
    ('institute@local.test', NULL, NULL, NULL, 'Local University',
     '{"subcategory":"University","website":"https://example.edu/","collabInt":"Internships and guest lectures"}'),
    ('investor@local.test', NULL, NULL, NULL, 'Ira Angels',
     '{"subcategory":"Individual Angel Investor","invInd":["Finance","Education"],"invStage":["Pre-seed","Seed"],"invRange":"10-50 lakh"}')
  ) AS d(email, headline, pitch, engagement, display_name, details)
  JOIN gcode_users u ON u.email = d.email;

UPDATE gcode_users SET short_bio = 'Strategy consultant for early-stage firms.' WHERE email = 'expert@local.test';

INSERT INTO gcode_expert_domains (user_id, domain_id)
SELECT u.user_id, (SELECT id FROM gcode_domains WHERE name = 'Consulting') FROM gcode_users u WHERE u.email = 'expert@local.test';

INSERT INTO gcode_profile_skills (user_id, skill_id)
SELECT u.user_id, (SELECT min(id) FROM gcode_skills) FROM gcode_users u WHERE u.email IN ('expert@local.test', 'student@local.test');

-- the institution is an organisation account: it needs its owner and a logo
INSERT INTO gcode_profile_private (user_id, data)
SELECT user_id, '{"pocName":"Indu Registrar","pocDesig":"Registrar","pocEmail":"indu@example.edu","pocPhone":"+91 9000000000","pocAuth":"yes"}'::jsonb
  FROM gcode_users WHERE email = 'institute@local.test';

INSERT INTO gcode_profile_files (user_id, kind, name, mime, content, public_key)
SELECT user_id, 'logo', 'logo.png', 'image/png',
       decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
       md5(user_id::text)
  FROM gcode_users WHERE email = 'institute@local.test';

-- one open post, so the opportunities page has something to show
INSERT INTO gcode_opportunities (owner_user_id, opportunity_type, primary_domain_id, title, summary, status, engagement, work_mode, start_type, apply_by, duration_months, positions, experience_level, min_education, comp_type, opened_at)
SELECT user_id, 'INTERNSHIP', (SELECT min(id) FROM gcode_domains), 'Product design intern', 'Help redesign our onboarding screens.', 'OPEN', 'PART_TIME', 'REMOTE', 'IMMEDIATE', CURRENT_DATE + 60, 3, 1, 'FRESHER', 'ANY', 'UNPAID', now()
  FROM gcode_users WHERE full_name = 'Bina Business'
   AND NOT EXISTS (SELECT 1 FROM gcode_opportunities WHERE title = 'Product design intern');
