-- Plain SQL used by src/server/modules/opportunities and src/server/modules/lookups (Events-style /api/v1 routes).
-- Oracle: run as the schema owner (WKSP_GCODE2) after docs/sql/oracle/02_opportunities_2026-12-18.sql.
-- Least privilege: vocabularies are read-only to the app; the audit log is insert/select only (append-only);
-- nothing is ever deleted except a post's own junction rows and items, which an edit replaces.

-- vocabularies (curated by the schema owner, read by the app)
GRANT SELECT ON wksp_gcode2.gcode_cities TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_perks TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_study_fields TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_languages TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_domains TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_skills TO gcode_events_app;

-- posts and their facets
GRANT SELECT, INSERT, UPDATE ON wksp_gcode2.gcode_opportunities TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_skills TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_cities TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_domains TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_perks TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_study_fields TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_languages TO gcode_events_app;
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_opportunity_items TO gcode_events_app;

-- applications and the audit log
GRANT SELECT, INSERT, UPDATE ON wksp_gcode2.gcode_opportunity_applications TO gcode_events_app;
GRANT SELECT, INSERT ON wksp_gcode2.gcode_opportunity_events TO gcode_events_app;

-- account fields for the contact snapshot and the applicant profile
GRANT SELECT ON wksp_gcode2.gcode_users TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_roles TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_profile_skills TO gcode_events_app;

-- Postgres (Supabase): the app connects as the owner of the public tables, so it needs no grants here.
-- docs/sql/postgres/02_opportunities_2026-12-18.sql enables RLS with no policies on every new table and revokes
-- everything from anon and authenticated, so the PostgREST keys can't read them.
