// The local test database: a throwaway Postgres in Docker on this machine. Nothing here reaches Supabase.
export const CONTAINER = "gcode-advisory-pg";
export const DATABASE = "gcode_local";
export const DATABASE_URL = `postgres://advisory:advisory_local@127.0.0.1:15433/${DATABASE}`;
export const APP_URL = "http://localhost:3101";
export const LOGIN_PORT = 3999;
