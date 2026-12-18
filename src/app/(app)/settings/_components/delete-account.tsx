"use client";

import { useState } from "react";
import { Button } from "@/components/atoms";
import { Banner, Modal } from "@/components/molecules";
import { SettingGroup, ValueLine } from "@/components/domain";
import { withBase } from "@/lib/base-path";
import type { DeletionPreview } from "@/server/modules/account/deletion";

const rupees = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Delete the account for good. The dialog first shows what would be cancelled and what it costs. */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<DeletionPreview | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(init?: RequestInit) {
    const res = await fetch(withBase("/api/account/delete"), { credentials: "same-origin", ...init });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error ?? "Something went wrong. Please try again.");
    return json;
  }

  async function show() {
    setOpen(true);
    setPlan(null);
    setTyped("");
    setError(null);
    try {
      setPlan(await call());
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed }) });
      window.location.assign(withBase("/"));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <SettingGroup title="Delete account" description="For good. This cannot be undone.">
        <ValueLine
          text="Delete your GCODE account"
          sub="Removes your personal details and signs you out of GCODE Advisory and Events."
          action={
            <Button type="button" variant="danger" size="sm" onClick={show}>
              Delete account
            </Button>
          }
        />
      </SettingGroup>

      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        title="Delete your account?"
        footer={
          <>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setOpen(false)}>
              Keep my account
            </Button>
            <Button variant="danger" size="sm" loading={busy} disabled={!plan || !!plan.blocked || typed !== "DELETE"} onClick={remove}>
              Delete for good
            </Button>
          </>
        }
      >
        <div className="text-body text-text-secondary space-y-4">
          {error && <Banner tone="danger">{error}</Banner>}
          {!plan && !error && <p>Checking your sessions…</p>}
          {plan?.blocked && <Banner tone="warning">{plan.blocked}</Banner>}
          {plan && !plan.blocked && (
            <>
              <ul className="list-disc space-y-2 pl-5">
                <li>Your name, email, phone, photo and profile are removed. You are signed out of Advisory and Events.</li>
                <li>Records of past sessions and payments are kept without your details.</li>
                {plan.sessions.length === 0 && <li>You have no upcoming sessions.</li>}
              </ul>
              {plan.sessions.length > 0 && (
                <div>
                  <p className="text-text-primary font-semibold">These sessions will be cancelled, and the other person is emailed:</p>
                  <ul className="mt-2 space-y-2">
                    {plan.sessions.map((s) => (
                      <li key={s.bookingId} className="border-border-light rounded-md border px-3 py-2">
                        <span className="text-text-primary">{s.with}</span> · {when(s.startAt)}
                        {s.paidMinor > 0 && (
                          <span className="block">
                            {s.role === "expert"
                              ? `They get all of ${rupees(s.paidMinor)} back.`
                              : `You get ${rupees(s.refundMinor)} back of ${rupees(s.paidMinor)}.`}
                          </span>
                        )}
                        {s.late && <span className="text-danger block">Less than 24 hours away.</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {plan.holdsEarnings && (
                <Banner tone="danger">
                  <b>Penalty:</b> a confirmed session is less than 24 hours away, so your unpaid earnings of {rupees(plan.unpaidMinor)} will be held and not
                  paid out.
                </Banner>
              )}
              <label className="block">
                <span className="text-text-primary">Type DELETE to confirm</span>
                <input
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  className="border-border-light focus-visible:ring-danger mt-1 block w-full rounded-md border px-3 py-2 focus-visible:ring-2 focus-visible:outline-none"
                />
              </label>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
