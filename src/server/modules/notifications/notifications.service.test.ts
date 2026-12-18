import { describe, expect, it, vi } from "vitest";

// the repository's default connection comes from the shared db package; these tests hand in their own repository
vi.mock("../../db/transaction", () => ({ standalone: vi.fn() }));

const { createNotificationsService } = await import("./notifications.service");
const { markReadSchema, savePrefsSchema } = await import("./notifications.schemas");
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
    await expect(createNotificationsService(repo).savePrefs("1", { quietTo: "25:00" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      status: 400,
      message: "Quiet hours must be a time like 22:00",
    });
    expect(repo.savePrefs).not.toHaveBeenCalled();
  });
});

describe("bell", () => {
  it("lists the items with the unread count", async () => {
    const repo = fakeRepo();
    repo.latest.mockResolvedValueOnce([
      { id: 7, type: "ACCEPTED", title: "t", body: "Hello A,\n\nDone.", link: null, created_at: "2026-12-01T00:00:00Z", unread: 0 },
    ] as never);
    expect(await createNotificationsService(repo).list("1")).toEqual({
      unread: 2,
      items: [{ id: 7, type: "ACCEPTED", title: "t", text: "Done.", link: null, createdAt: "2026-12-01T00:00:00Z", unread: false }],
    });
  });

  it("marks one, or all when no id is given", async () => {
    const repo = fakeRepo();
    const svc = createNotificationsService(repo);
    expect(await svc.markRead("1", 5)).toEqual({ ok: true });
    await svc.markRead("1", null);
    await svc.markRead("1");
    expect(repo.markRead.mock.calls).toEqual([["1", 5], ["1", null], ["1", null]]);
  });
});

describe("mark-read body", () => {
  it("takes {} or a null id as all", () => {
    expect(markReadSchema.parse({}).id).toBeUndefined();
    expect(markReadSchema.parse({ id: null }).id).toBeNull();
  });

  it("takes a positive whole id, also as a numeric string", () => {
    expect(markReadSchema.parse({ id: 12 }).id).toBe(12);
    expect(markReadSchema.parse({ id: "12" }).id).toBe(12);
  });

  it.each([0, -1, 1.5, "abc", Number.MAX_SAFE_INTEGER + 2])("refuses id %s", (id) => {
    expect(markReadSchema.safeParse({ id }).success).toBe(false);
  });
});

describe("prefs body", () => {
  it("takes any subset and drops unknown keys", () => {
    expect(savePrefsSchema.parse({ quietOn: true, quietFrom: "23:30", other: 1 })).toEqual({ quietOn: true, quietFrom: "23:30" });
    expect(savePrefsSchema.parse({})).toEqual({});
  });

  it("wants on/off as booleans", () => {
    const r = savePrefsSchema.safeParse({ emailOn: "Y" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Settings must be on or off.");
  });

  it.each(["24:00", "7:00", "12:60", 1320, ""])("refuses quiet time %s", (quietTo) => {
    const r = savePrefsSchema.safeParse({ quietTo });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Choose a time for quiet hours.");
  });

  it("accepts 00:00 and 23:59", () => {
    expect(savePrefsSchema.parse({ quietFrom: "00:00", quietTo: "23:59" })).toEqual({ quietFrom: "00:00", quietTo: "23:59" });
  });
});
