-- GCODE_PROFILE_API.role_of: accept BUSINESS, the landing page's new name for STARTUP (same ROLE_ID 3).
-- Run as the schema owner, before or after gcode.in's 2026-12-14-sign-up-roles.sql. Edits the installed package body in place,
-- so it keeps whatever version is there; safe to run more than once.
DECLARE
  c_old CONSTANT VARCHAR2(100) := q'[WHEN 'STARTUP' THEN 'startup']';
  c_new CONSTANT VARCHAR2(200) := q'[WHEN 'STARTUP' THEN 'startup' WHEN 'BUSINESS' THEN 'startup']';
  v_src CLOB := 'CREATE OR REPLACE ';
BEGIN
  FOR r IN (SELECT text FROM user_source WHERE name = 'GCODE_PROFILE_API' AND type = 'PACKAGE BODY' ORDER BY line) LOOP
    v_src := v_src || r.text;
  END LOOP;
  IF INSTR(v_src, q'[WHEN 'BUSINESS' THEN]') > 0 THEN
    RETURN;
  END IF;
  IF INSTR(v_src, c_old) = 0 THEN
    RAISE_APPLICATION_ERROR(-20000, 'role_of not found as expected: nothing changed');
  END IF;
  EXECUTE IMMEDIATE REPLACE(v_src, c_old, c_new);
END;
/
