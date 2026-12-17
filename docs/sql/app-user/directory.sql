-- Plain SQL used by src/server/modules/directory and src/server/modules/slots (ported from GCODE_DIRECTORY_API,
-- GCODE_DIRECTORY_GUEST_API and GCODE_SLOTS_API). Run as the schema owner, before deploying with DB_DIRECT=true.
GRANT SELECT ON wksp_gcode2.gcode_users TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_roles TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_profiles TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_profile_career TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_profile_education TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_profile_skills TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_skills TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_expert_domains TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_domains TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_services TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_service_types TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_service_availability TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_days_off TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_bookings TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_ratings TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.v_gcode_user_rating TO gcode_events_app;
GRANT EXECUTE ON wksp_gcode2.gcode_can_take_paid TO gcode_events_app;
GRANT EXECUTE ON wksp_gcode2.gcode_payments_enabled TO gcode_events_app;
GRANT EXECUTE ON wksp_gcode2.gcode_public_slug TO gcode_events_app;
GRANT EXECUTE ON wksp_gcode2.gcode_profile_api TO gcode_events_app;
