"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/atoms";
import { ApiError, v1Request } from "@/lib/api/client";
import type { ProfileView } from "@/server/modules/profile/profile.schemas";

/** Publish or take down the profile from the profile view, the same calls the editor makes. Refuses below 100% (the server checks). */
export function PublishControl({ published, complete }: { published: boolean; complete: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(publish: boolean) {
    setBusy(true);
    setError(null);
    try {
      await v1Request<ProfileView>("/profile/publish", { method: publish ? "POST" : "DELETE" });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === "INTERNAL" ? "Something went wrong. Please try again." : e.message) : "Network problem. Check your connection and try again.");
    }
    setBusy(false);
  }

  if (!published && !complete) return null;
  return (
    <div>
      <Button size="sm" variant={published ? "outline" : "primary"} loading={busy} className="w-full" onClick={() => run(!published)}>
        {published ? "Unpublish" : "Publish profile"}
      </Button>
      {error && (
        <p className="text-small text-danger mt-2" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
