"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Badge, Button, Checkbox, Icon, Skeleton } from "@/components/atoms";
import { Banner, Modal, StepIndicator } from "@/components/molecules";
import { ApiError } from "@/lib/api/client";
import { useLoaded } from "@/lib/booking/use-loaded";
import { opportunitiesApi } from "@/lib/opportunities/client";
import { APPLICATION_STATUS_LABEL, APPLICATION_STATUS_TONE } from "@/lib/opportunities/labels";
import type { ApplyPreview, MyApplication, OpportunityDetail } from "@/server/modules/opportunities/opportunities.schemas";
import { OpportunityDetailView } from "./opportunity-detail";

type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };
const settle = <T,>(p: Promise<T>): Promise<Loaded<T>> =>
  p.then(
    (data) => ({ ok: true as const, data }),
    (e: unknown) => ({ ok: false as const, message: e instanceof ApiError ? e.message : "Something went wrong. Please try again." }),
  );

/**
 * View a post, then apply in a second step that shows exactly what will be shared (read from your account by the
 * server), lets you opt in to sharing your phone, and keeps Submit disabled until the consent box is ticked.
 */
export function OpportunityDialog({ id, onClose, onApplied }: { id: number; onClose: () => void; onApplied: (title: string) => void }) {
  const router = useRouter();
  const [step, setStep] = useState<"view" | "consent">("view");
  const [applied, setApplied] = useState<MyApplication | null>(null);
  const detail = useLoaded<Loaded<OpportunityDetail>>(`detail|${id}`, () => settle(opportunitiesApi.detail(id)));
  const preview = useLoaded<Loaded<ApplyPreview>>(step === "consent" ? `preview|${id}` : null, () => settle(opportunitiesApi.applyPreview(id)));

  const [sharePhone, setSharePhone] = useState(false);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const o = detail?.ok ? detail.data : null;
  const mine = applied ?? o?.myApplication ?? null;

  async function submit() {
    if (!o || !preview?.ok || !consent || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await opportunitiesApi.apply(id, { sharePhone, consentVersion: preview.data.consentVersion });
      setApplied(res);
      setStep("view");
      onApplied(o.title);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Your application couldn’t be sent. Please try again.");
    } finally {
      setSending(false);
    }
  }

  const footer =
    step === "view" ? (
      <div className="flex flex-wrap items-center justify-end gap-3">
        {mine ? (
          <span className="text-body text-text-secondary flex items-center gap-2">
            You applied <Badge tone={APPLICATION_STATUS_TONE[mine.status]} size="sm">{APPLICATION_STATUS_LABEL[mine.status]}</Badge>
          </span>
        ) : o?.isMine ? (
          <span className="text-body text-text-secondary">This is your post.</span>
        ) : o && !o.canApply ? (
          <span className="text-body text-text-secondary">You can’t apply to this opportunity.</span>
        ) : null}
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        {o?.canApply && !mine && <Button onClick={() => setStep("consent")}>Apply</Button>}
      </div>
    ) : (
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="outline" onClick={() => setStep("view")} disabled={sending}>
          Back
        </Button>
        <Button onClick={submit} disabled={!consent || !preview?.ok} loading={sending}>
          Submit application
        </Button>
      </div>
    );

  return (
    <Modal open onClose={onClose} title={o?.title ?? "Opportunity"} size="xl" footer={footer}>
      {detail === null ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : !detail.ok ? (
        <Banner tone="danger">{detail.message}</Banner>
      ) : step === "view" ? (
        <OpportunityDetailView o={detail.data} />
      ) : (
        <div className="space-y-5">
          <StepIndicator
            steps={[
              { label: "Review", status: "completed" },
              { label: "Consent", status: "current" },
              { label: "Sent", status: "upcoming" },
            ]}
          />
          {preview === null ? (
            <Skeleton className="h-32 w-full" />
          ) : !preview.ok ? (
            <Banner tone="danger">{preview.message}</Banner>
          ) : (
            <>
              <section aria-labelledby="share-heading" className="border-border-light bg-bg-subtle space-y-3 rounded-md border p-4">
                <h3 id="share-heading" className="text-body text-text-primary flex items-center gap-2 font-semibold">
                  <Icon icon={Lock} size="sm" /> What {o?.posterName ?? "the poster"} will see
                </h3>
                <dl className="text-body grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-text-secondary">Name</dt>
                  <dd className="text-text-primary font-medium">{preview.data.name}</dd>
                  <dt className="text-text-secondary">Email</dt>
                  <dd className="text-text-primary font-medium break-all">{preview.data.email}</dd>
                  <dt className="text-text-secondary">Phone</dt>
                  <dd className="text-text-primary font-medium">
                    {sharePhone && preview.data.phone ? (
                      <>
                        {preview.data.phone}
                        <span className="text-small text-text-secondary"> ({preview.data.phoneVerified ? "verified" : "not verified"})</span>
                      </>
                    ) : (
                      <span className="text-text-secondary">Not shared</span>
                    )}
                  </dd>
                </dl>
                <p className="text-small text-text-secondary">These come from your account and are copied as they are now. Update your profile first if anything is wrong.</p>
              </section>
              <Checkbox
                id="share-phone"
                label={preview.data.phone ? "Also share my phone number" : "Also share my phone number (add one to your profile first)"}
                checked={sharePhone}
                disabled={!preview.data.phone}
                onChange={(e) => setSharePhone(e.target.checked)}
              />
              <Banner tone="info">{preview.data.consentText}</Banner>
              <Checkbox id="consent" label="I agree to share these details with the poster" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
              {error && <Banner tone="danger">{error}</Banner>}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
