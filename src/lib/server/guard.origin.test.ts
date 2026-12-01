import { afterEach, describe, expect, it, vi } from "vitest";
import { checkOrigin } from "./guard";
import { isAllowedOrigin } from "./env";

const post = (headers: Record<string, string>) => new Request("https://advisory-uat.vercel.app/advisory/api/auth/sign-out", { method: "POST", headers });

afterEach(() => vi.unstubAllEnvs());

describe("isAllowedOrigin", () => {
  it("accepts the GCODE sites with nothing configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(isAllowedOrigin("https://uat.gcode.in")).toBe(true);
    expect(isAllowedOrigin("https://gcode.in")).toBe(true);
  });

  it("rejects look-alikes and anything else", () => {
    expect(isAllowedOrigin("https://uat.gcode.in.evil.example")).toBe(false);
    expect(isAllowedOrigin("https://advisory-uat.vercel.app")).toBe(false);
    expect(isAllowedOrigin(null)).toBe(false);
  });

  it("adds NEXT_PUBLIC_SITE_URL and ALLOWED_ORIGINS", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example/advisory");
    vi.stubEnv("ALLOWED_ORIGINS", "https://a.example, https://b.example");
    expect(isAllowedOrigin("https://preview.example")).toBe(true);
    expect(isAllowedOrigin("https://b.example")).toBe(true);
  });
});

describe("checkOrigin", () => {
  it("lets a same-origin request from uat.gcode.in through (the sign-out 403)", () => {
    expect(checkOrigin(post({ origin: "https://uat.gcode.in", "sec-fetch-site": "same-origin" }))).toBeNull();
  });

  it("blocks cross-site and foreign origins", () => {
    expect(checkOrigin(post({ origin: "https://uat.gcode.in", "sec-fetch-site": "cross-site" }))?.status).toBe(403);
    expect(checkOrigin(post({ origin: "https://evil.example", "sec-fetch-site": "same-origin" }))?.status).toBe(403);
    expect(checkOrigin(post({}))?.status).toBe(403);
  });
});
