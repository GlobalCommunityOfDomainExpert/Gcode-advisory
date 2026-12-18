"use client";

import { useState } from "react";
import { Button } from "@/components/atoms";
import { Banner, EmptyState } from "@/components/molecules";
import { PageHeader } from "@/components/layout";
import { ApiError, v1Request } from "@/lib/api/client";
import { withBase } from "@/lib/base-path";
import type { VerificationRequest } from "@/server/modules/organisation/organisation.service";

export function ReviewList({ initial }: { initial: VerificationRequest[] }) {
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function review(userId: string, approve: boolean) {
    setBusy(userId);
    setError(null);
    try {
      await v1Request("/admin/verifications", { method: "POST", body: { userId, approve } });
      setRows((list) => list.filter((r) => r.userId !== userId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Network problem. Please try again.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Admin" title="Verification requests" subtitle="Approve to show the Verified badge on the organisation’s profile." />
      {error && <Banner tone="danger">{error}</Banner>}
      {rows.length === 0 && <EmptyState title="Nothing to review" description="New requests appear here." />}
      {rows.map((r) => (
        <div key={r.userId} className="bg-surface-light ring-primary/10 text-body space-y-1 rounded-lg p-5 shadow-sm ring-1">
          <p className="text-large text-text-primary font-bold">{r.organisation}</p>
          <p className="text-text-secondary">
            {r.owner} · {r.email} · work email {r.workEmail || "not given"}
          </p>
          <p className="text-text-secondary">
            Registration {r.regNo} · website {r.website || "not given"}
          </p>
          <div className="flex items-center gap-3 pt-2">
            {r.proofUrl && (
              <a href={withBase(r.proofUrl)} target="_blank" rel="noreferrer" className="text-primary font-semibold underline">
                Open proof
              </a>
            )}
            <Button size="sm" loading={busy === r.userId} onClick={() => review(r.userId, true)}>
              Approve
            </Button>
            <Button size="sm" variant="outline" disabled={busy === r.userId} onClick={() => review(r.userId, false)}>
              Reject
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
