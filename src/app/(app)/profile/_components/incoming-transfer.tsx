"use client";

import { useState } from "react";
import { Button } from "@/components/atoms";
import { Banner } from "@/components/molecules";
import { ApiError, v1Request } from "@/lib/api/client";
import type { IncomingTransfer } from "@/server/modules/organisation/organisation.service";

/** Shown to the person an organisation account is being handed to. */
export function IncomingTransfers({ offers }: { offers: IncomingTransfer[] }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function accept(from: string) {
    setBusy(from);
    setError(null);
    try {
      await v1Request("/organisation/transfer/accept", { method: "POST", body: { from } });
      window.location.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Network problem. Please try again.");
      setBusy("");
    }
  }

  if (!offers.length) return null;
  return (
    <div className="mb-4 space-y-3">
      {error && <Banner tone="danger">{error}</Banner>}
      {offers.map((o) => (
        <Banner key={o.from} tone="warning">
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>
              You’ve been asked to take over <b>{o.organisation}</b>. Accepting replaces your unpublished profile.
            </span>
            <Button type="button" size="sm" loading={busy === o.from} onClick={() => accept(o.from)}>
              Accept
            </Button>
          </span>
        </Banner>
      ))}
    </div>
  );
}
