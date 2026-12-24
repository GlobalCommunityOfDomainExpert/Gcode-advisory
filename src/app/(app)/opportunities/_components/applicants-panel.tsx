"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone, Users } from "lucide-react";
import { Badge, Button, ButtonLink, Icon, Select, Skeleton } from "@/components/atoms";
import { Toast } from "@/components/layout";
import { Banner, EmptyState, Modal, ToggleGroup } from "@/components/molecules";
import { ApiError } from "@/lib/api/client";
import { timeAgo } from "@/lib/booking/time";
import { useLoaded } from "@/lib/booking/use-loaded";
import { opportunitiesApi } from "@/lib/opportunities/client";
import {
  APPLICATION_ACTION_LABEL,
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  REJECT_REASON_LABEL,
} from "@/lib/opportunities/labels";
import {
  APPLICATION_STATUSES,
  REJECT_REASONS,
  type ApplicantProfile,
  type ApplicationAction,
  type ApplicationCounts,
  type ApplicationStatus,
  type ApplicationView,
  type RejectReason,
} from "@/server/modules/opportunities/opportunities.schemas";

type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };
const settle = <T,>(p: Promise<T>): Promise<Loaded<T>> =>
  p.then(
    (data) => ({ ok: true as const, data }),
    (e: unknown) => ({ ok: false as const, message: e instanceof ApiError ? e.message : "Couldn’t load this. Please try again." }),
  );

function ProfileDialog({ id, appId, onClose }: { id: number; appId: number; onClose: () => void }) {
  const p = useLoaded<Loaded<ApplicantProfile>>(`profile|${id}|${appId}`, () => settle(opportunitiesApi.applicantProfile(id, appId)));
  return (
    <Modal open onClose={onClose} title={p?.ok ? p.data.name : "Applicant"} size="lg">
      {p === null ? (
        <Skeleton className="h-32 w-full" />
      ) : !p.ok ? (
        <Banner tone="danger">{p.message}</Banner>
      ) : (
        <div className="space-y-4">
          <p className="text-small text-text-secondary">
            {[p.data.role, p.data.location].filter(Boolean).join(" · ") || "No details on the profile yet"}
          </p>
          {p.data.bio && <p className="text-body text-text-primary whitespace-pre-line">{p.data.bio}</p>}
          {p.data.skills.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Skills">
              {p.data.skills.map((s) => (
                <li key={s} className="border-border-light bg-bg-light text-small rounded-full border px-2.5 py-0.5">
                  {s}
                </li>
              ))}
            </ul>
          )}
          <Contact c={p.data.contact} />
        </div>
      )}
    </Modal>
  );
}

function Contact({ c }: { c: ApplicationView["contact"] }) {
  return (
    <div className="text-body flex flex-wrap gap-x-5 gap-y-1">
      <a href={`mailto:${c.email}`} className="text-primary inline-flex items-center gap-1.5 break-all underline-offset-2 hover:underline">
        <Icon icon={Mail} size="sm" /> {c.email}
      </a>
      {c.phone ? (
        <a href={`tel:${c.phone}`} className="text-primary inline-flex items-center gap-1.5 underline-offset-2 hover:underline">
          <Icon icon={Phone} size="sm" /> {c.phone}
        </a>
      ) : (
        <span className="text-text-secondary inline-flex items-center gap-1.5">
          <Icon icon={Phone} size="sm" /> Phone not shared
        </span>
      )}
    </div>
  );
}

/**
 * Applicants by status, with counts and the contact details each one consented to share. Buttons are only the moves
 * the server allows from the applicant's status; reject asks for a reason.
 */
export function ApplicantsPanel({ id, counts, initial }: { id: number; counts: ApplicationCounts; initial: ApplicationView[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<ApplicationStatus>("APPLIED");
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<ApplicationView | null>(null);
  const [reason, setReason] = useState<RejectReason>("SKILLS_MISMATCH");
  const [profile, setProfile] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // the server rendered the first tab; other tabs (and any tab after a change) are fetched
  const fetched = useLoaded<Loaded<ApplicationView[]>>(tab === "APPLIED" && tick === 0 ? null : `apps|${id}|${tab}|${tick}`, () =>
    settle(opportunitiesApi.applications(id, tab).then((r) => r.data)),
  );
  const list: Loaded<ApplicationView[]> | null = tab === "APPLIED" && tick === 0 ? { ok: true, data: initial } : fetched;

  async function move(a: ApplicationView, action: ApplicationAction, rejectReason?: RejectReason) {
    setBusy(a.id);
    setError(null);
    try {
      const res = await opportunitiesApi.setApplicationStatus(id, a.id, action, rejectReason);
      setRejecting(null);
      setToast(`${a.contact.name}: ${APPLICATION_STATUS_LABEL[res.status].toLowerCase()}.`);
      setTick((t) => t + 1);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn’t work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="applicants-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="applicants-heading" className="text-h4 text-text-primary font-semibold">
          Applicants
        </h2>
        <ToggleGroup
          ariaLabel="Applicants by status"
          value={tab}
          onChange={(v) => setTab(v as ApplicationStatus)}
          options={APPLICATION_STATUSES.map((s) => ({
            value: s,
            label: (
              <>
                {APPLICATION_STATUS_LABEL[s]}
                {counts[s] > 0 && (
                  <span className={`text-small ml-2 rounded-full px-1.5 py-0.5 leading-none font-semibold ${s === tab ? "bg-secondary-light text-secondary" : "bg-surface-light text-text-secondary"}`}>
                    {counts[s]}
                  </span>
                )}
              </>
            ),
          }))}
        />
      </div>
      <p className="text-small text-text-secondary">Contact details are shown only because each applicant agreed to share them with you. Use them only for this opportunity.</p>
      {error && !rejecting && <Banner tone="danger">{error}</Banner>}

      {list === null ? (
        <Skeleton className="h-24 w-full" />
      ) : !list.ok ? (
        <Banner tone="danger">{list.message}</Banner>
      ) : list.data.length === 0 ? (
        <div className="border-border-hover bg-surface-light/60 rounded-md border-2 border-dashed">
          <EmptyState icon={Users} title={`No ${APPLICATION_STATUS_LABEL[tab].toLowerCase()} applicants`} description="Applicants appear here as soon as they apply." />
        </div>
      ) : (
        <ul className="space-y-3">
          {list.data.map((a) => (
            <li key={a.id} className="border-border-light bg-surface-light space-y-3 rounded-md border p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-body text-text-primary font-semibold">{a.contact.name}</p>
                  <p className="text-small text-text-secondary">
                    {a.applicantRole ?? "Member"} · applied {timeAgo(a.appliedAt)}
                    {a.rejectReason && ` · ${REJECT_REASON_LABEL[a.rejectReason]}`}
                  </p>
                </div>
                <Badge tone={APPLICATION_STATUS_TONE[a.status]} size="sm">
                  {APPLICATION_STATUS_LABEL[a.status]}
                </Badge>
              </div>
              <Contact c={a.contact} />
              <div className="flex flex-wrap gap-2">
                {a.profileSlug ? (
                  <ButtonLink size="sm" variant="ghost" href={`/experts/${a.profileSlug}`} target="_blank" rel="noopener">
                    View profile
                  </ButtonLink>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setProfile(a.id)}>
                    View profile
                  </Button>
                )}
                {a.allowedActions.map((act) =>
                  act === "reject" ? (
                    <Button key={act} size="sm" variant="outline" disabled={busy !== null} onClick={() => setRejecting(a)}>
                      {APPLICATION_ACTION_LABEL[act]}
                    </Button>
                  ) : (
                    <Button key={act} size="sm" variant={act === "hire" ? "success" : "primary"} loading={busy === a.id} disabled={busy !== null} onClick={() => move(a, act)}>
                      {APPLICATION_ACTION_LABEL[act]}
                    </Button>
                  ),
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {rejecting && (
        <Modal
          open
          onClose={() => setRejecting(null)}
          title={`Reject ${rejecting.contact.name}?`}
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setRejecting(null)}>
                Cancel
              </Button>
              <Button variant="danger" loading={busy === rejecting.id} onClick={() => move(rejecting, "reject", reason)}>
                Reject
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <label htmlFor="reject-reason" className="text-body text-text-primary block space-y-1.5 font-medium">
              <span>Reason</span>
              <Select id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value as RejectReason)}>
                {REJECT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {REJECT_REASON_LABEL[r]}
                  </option>
                ))}
              </Select>
            </label>
            {error && <Banner tone="danger">{error}</Banner>}
          </div>
        </Modal>
      )}
      {profile !== null && <ProfileDialog id={id} appId={profile} onClose={() => setProfile(null)} />}
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </section>
  );
}
