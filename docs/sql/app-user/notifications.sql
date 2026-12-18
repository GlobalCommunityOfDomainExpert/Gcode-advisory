-- Table access for the ported notification routes (src/server/modules/notifications).
-- The app user only had EXECUTE on the packages; plain SQL needs grants on the tables.
-- Run as WKSP_GCODE2 (or ADMIN) before deploying with DB_DIRECT=true.
GRANT SELECT, UPDATE ON wksp_gcode2.gcode_notifications TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE ON wksp_gcode2.gcode_notify_prefs TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_users TO gcode_events_app;
