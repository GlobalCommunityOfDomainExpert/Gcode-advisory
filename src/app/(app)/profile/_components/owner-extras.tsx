"use client";

import { useState } from "react";
import { Button } from "@/components/atoms";
import { Banner } from "@/components/molecules";
import { ApiError, v1Request } from "@/lib/api/client";
import { TextField } from "./fields";
import type { TabContext } from "./tab-bodies";

const WEBSITE_KEY = { startup: "domain", institute: "website", investor: "invWebsite" } as const;
const domainOf = (v: string) => v.toLowerCase().replace(/^.*@/, "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim();

/** Under the account owner's fields: does the work email match the website, the badge's state, and handing the account on. */
export function OwnerExtras({ ctx }: { ctx: TabContext }) {
  const { doc } = ctx;
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mail = domainOf(doc.fields.pocEmail ?? "");
  const site = domainOf(doc.fields[WEBSITE_KEY[doc.role as keyof typeof WEBSITE_KEY]] ?? "");

  async function send(method: "POST" | "DELETE") {
    setBusy(true);
    setError(null);
    try {
      const res = await v1Request<{ transferTo: string }>("/organisation/transfer", { method, ...(method === "POST" ? { body: { email } } : {}) });
      ctx.reload({ ...doc, transferTo: res.transferTo });
      setEmail("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {!mail || !site ? (
        <Banner tone="info">Use your work email. If its domain matches the organisation website, verification is quicker.</Banner>
      ) : mail === site ? (
        <Banner tone="success">
          Email domain matches <b>{site}</b>.
        </Banner>
      ) : (
        <Banner tone="warning">
          <b>{mail}</b> doesn’t match the website <b>{site}</b>: add a proof document to get verified.
        </Banner>
      )}
      {doc.verification === "PENDING" && <Banner tone="info">Submitted: GCODE will review it before showing the Verified badge.</Banner>}
      {doc.verification === "VERIFIED" && <Banner tone="success">Your organisation is verified.</Banner>}
      {doc.verification === "REJECTED" && <Banner tone="danger">The proof could not be verified. Upload a clearer document to ask again.</Banner>}

      <div className="border-border-light space-y-3 border-t pt-4">
        <p className="text-body text-text-primary font-bold">Transfer ownership</p>
        {error && <Banner tone="danger">{error}</Banner>}
        {doc.transferTo ? (
          <Banner tone="warning">
            <span className="flex flex-wrap items-center justify-between gap-3">
              <span>
                Waiting for <b>{doc.transferTo}</b>. You stay the owner until they accept it on their profile page.
              </span>
              <Button type="button" variant="secondary" size="sm" loading={busy} onClick={() => send("DELETE")}>
                Cancel request
              </Button>
            </span>
          </Banner>
        ) : (
          <>
            <p className="text-small text-text-secondary">Hand the account to a colleague. They need a GCODE account in the same category, and nothing changes until they accept.</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-56 flex-1">
                <TextField id="f-transferTo" label="New owner’s work email" type="email" value={email} onChange={setEmail} maxLength={254} />
              </div>
              <Button type="button" variant="secondary" size="sm" loading={busy} disabled={!email} onClick={() => send("POST")}>
                Send request
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
