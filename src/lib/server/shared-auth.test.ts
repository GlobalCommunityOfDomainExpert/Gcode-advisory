import { afterEach, describe, expect, it, vi } from "vitest";

const headerValues = new Map<string, string>();
vi.mock("next/headers", () => ({ headers: async () => ({ get: (k: string) => headerValues.get(k) ?? null }) }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));

const { toSharedAuth } = await import("./shared-auth");

afterEach(() => {
  headerValues.clear();
  redirect.mockClear();
  vi.unstubAllEnvs();
});

describe("toSharedAuth", () => {
  it("goes to the shared page on the site the visitor is on (gcode.in's proxy header)", async () => {
    headerValues.set("x-gcode-origin", "https://uat.gcode.in");
    headerValues.set("host", "advisory-uat.vercel.app");
    await expect(toSharedAuth("/sign-in?redirect=%2Fadvisory%2Fdashboard")).rejects.toThrow(
      "REDIRECT https://uat.gcode.in/sign-in?redirect=%2Fadvisory%2Fdashboard",
    );
  });

  it("ignores a proxy header for a site Advisory is not served on", async () => {
    headerValues.set("x-gcode-origin", "https://evil.example");
    headerValues.set("host", "advisory-uat.vercel.app");
    headerValues.set("x-forwarded-proto", "https");
    await expect(toSharedAuth("/sign-in")).rejects.toThrow("REDIRECT https://advisory-uat.vercel.app/sign-in");
  });

  it("never follows NEXT_PUBLIC_SITE_URL to another domain", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://advisory-uat.vercel.app");
    headerValues.set("x-gcode-origin", "https://gcode.in");
    await expect(toSharedAuth("/forgot-password")).rejects.toThrow("REDIRECT https://gcode.in/forgot-password");
  });

  it("uses an absolute SHARED_AUTH_URL link as it is", async () => {
    await expect(toSharedAuth("http://localhost:3003/sign-up")).rejects.toThrow("REDIRECT http://localhost:3003/sign-up");
  });
});
