"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Select } from "@/components/atoms";
import { Toast } from "@/components/layout";
import { Banner, Modal } from "@/components/molecules";
import { ApiError } from "@/lib/api/client";
import { opportunitiesApi } from "@/lib/opportunities/client";
import { CLOSE_REASON_LABEL, POST_ACTION_LABEL } from "@/lib/opportunities/labels";
import { CLOSE_REASONS, type CloseReason, type PostAction } from "@/server/modules/opportunities/opportunities.schemas";

const DONE: Record<PostAction, string> = {
  activate: "Published: people can now find and apply to it.",
  pause: "Paused: it’s hidden from browse and takes no applications.",
  resume: "Open again.",
  close: "Closed. Applicants stay here for you to review.",
};

/** The review page's status buttons: only the actions the server says are allowed now. Close asks for a reason. */
export function PostStatusActions({ id, actions, canEdit }: { id: number; actions: PostAction[]; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<PostAction | null>(null);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<CloseReason>("FILLED");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function run(action: PostAction, closeReason?: CloseReason) {
    setBusy(action);
    setError(null);
    try {
      await opportunitiesApi.setStatus(id, action, closeReason);
      setClosing(false);
      setToast(DONE[action]);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn’t work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {canEdit && (
          <ButtonLink href={`/opportunities/mine/${id}/edit`} variant="outline">
            Edit
          </ButtonLink>
        )}
        {actions
          .filter((a) => a !== "close")
          .map((a) => (
            <Button key={a} variant={a === "pause" ? "outline" : "primary"} loading={busy === a} disabled={busy !== null} onClick={() => run(a)}>
              {POST_ACTION_LABEL[a]}
            </Button>
          ))}
        {actions.includes("close") && (
          <Button variant="danger" disabled={busy !== null} onClick={() => setClosing(true)}>
            Close
          </Button>
        )}
      </div>
      {error && !closing && <Banner tone="danger">{error}</Banner>}
      <Modal
        open={closing}
        onClose={() => setClosing(false)}
        title="Close this post?"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setClosing(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={busy === "close"} onClick={() => run("close", reason)}>
              Close post
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-body text-text-secondary">A closed post can’t be reopened or edited. You can still review and hire its applicants.</p>
          <label className="text-body text-text-primary block space-y-1.5 font-medium" htmlFor="close-reason">
            <span>Reason</span>
            <Select id="close-reason" value={reason} onChange={(e) => setReason(e.target.value as CloseReason)}>
              {CLOSE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {CLOSE_REASON_LABEL[r]}
                </option>
              ))}
            </Select>
          </label>
          {error && <Banner tone="danger">{error}</Banner>}
        </div>
      </Modal>
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </div>
  );
}
