import { describe, expect, it } from "vitest";
import { isBrowseOnly, ROLE_BY_NAME } from "./types";

describe("account roles", () => {
  it("treats STARTUP and its new name BUSINESS as the same profile", () => {
    expect(ROLE_BY_NAME.BUSINESS).toBe("startup");
    expect(ROLE_BY_NAME.STARTUP).toBe("startup");
  });

  it("gives investors a profile; only admins are browse-only", () => {
    expect(ROLE_BY_NAME.INVESTOR).toBe("investor");
    expect(isBrowseOnly("INVESTOR")).toBe(false);
    expect(isBrowseOnly("ADMIN")).toBe(true);
  });
});
