import { describe, expect, it } from "vitest";
import { isBrowseOnly, ROLE_BY_NAME } from "./types";

describe("account roles", () => {
  it("treats STARTUP and its new name BUSINESS as the same profile", () => {
    expect(ROLE_BY_NAME.BUSINESS).toBe("startup");
    expect(ROLE_BY_NAME.STARTUP).toBe("startup");
  });

  it("lets investors browse until they have a profile", () => {
    expect(isBrowseOnly("INVESTOR")).toBe(true);
    expect(ROLE_BY_NAME.INVESTOR).toBeUndefined();
    expect(isBrowseOnly("EXPERT")).toBe(false);
  });
});
