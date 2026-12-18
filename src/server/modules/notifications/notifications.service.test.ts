import { describe, expect, it, vi } from "vitest";

// the repository's default connection comes from the shared db package; these tests hand in their own repository
vi.mock("../../db/transaction", () => ({ standalone: vi.fn() }));
vi.mock("../../../lib/server/guard", () => ({ fail: vi.fn(), json: vi.fn() }));

const { createNotificationsService } = await import("./notifications.service");
const { previewText, toItem } = await import("./notifications.mapper");
type Repo = import("./notifications.repository").NotificationsRepository;
type Row = import("./notifications.repository").PrefsRow;

function fakeRepo(start: Row | null = null) {
  let row = start;
  return {
    unreadCount: vi.fn(async () => 2),
    latest: vi.fn(async () => []),
    markRead: vi.fn(async () => {}),
    prefs: vi.fn(async () => row),
    savePrefs: vi.fn(async (_: string, next: Row) => {
      row = next;
    }),
  } satisfies Repo;
}

describe("bell text", () => {
  it("drops the greeting and keeps the first paragraph", () => {
    expect(previewText("Hello Asha,\n\nYour session is confirmed.\n\nThank you")).toBe("Your session is confirmed.");
  });

  it("cuts long text to 140 characters", () => {
    expect(previewText("a".repeat(200))).toBe(`${"a".repeat(137)}...`);
  });

  it("turns a full link into a path inside the app", () => {
    const item = toItem({ id: 1, type: "ACCEPTED", title: "t", body: "b", link: "https://uat.gcode.in/advisory/bookings", created_at: "2026-12-01T00:00:00Z", unread: 1 });
    expect(item.link).toBe("/advisory/bookings");
    expect(item.unread).toBe(true);
  });
});

describe("settings", () => {
  it("answers the defaults when nothing was ever saved", async () => {
    expect(await createNotificationsService(fakeRepo()).prefs("1")).toEqual({ emailOn: true, inAppOn: true, quietOn: false, quietFrom: "22:00", quietTo: "07:00" });
  });

  it("changes only what was sent", async () => {
    const repo = fakeRepo({ email_on: "N", in_app_on: "Y", quiet_on: "N", quiet_from_min: 1320, quiet_to_min: 420 });
    const saved = await createNotificationsService(repo).savePrefs("1", { quietOn: true, quietFrom: "23:30" });
    expect(saved).toEqual({ emailOn: false, inAppOn: true, quietOn: true, quietFrom: "23:30", quietTo: "07:00" });
  });

  it("refuses a bad time without saving", async () => {
    const repo = fakeRepo();
    await expect(createNotificationsService(repo).savePrefs("1", { quietTo: "25:00" })).rejects.toThrow("Quiet hours");
    expect(repo.savePrefs).not.toHaveBeenCalled();
  });
});
