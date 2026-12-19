"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { guestAuthHref } from "@/lib/booking/guest";
import type { OpportunityFormLookups, OpportunityType } from "@/server/modules/opportunities/opportunities.schemas";
import { DRAFT_KEY, PostForm } from "../../../(app)/opportunities/_components/post-form";

const never = () => () => {};
const kept = () => {
  try {
    return localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
};

export function PublicPost({ lookups, posterName, type, guest }: { lookups: OpportunityFormLookups; posterName: string; type: OpportunityType; guest: boolean }) {
  const router = useRouter();
  // undefined on the server: the form waits for the browser, which holds what was typed before
  const draft = useSyncExternalStore<string | null | undefined>(never, kept, () => undefined);
  if (draft === undefined) return null;
  return (
    <PostForm
      lookups={lookups}
      posterName={posterName}
      type={type}
      keep={{ draft }}
      onSignIn={guest ? () => router.push(guestAuthHref("sign-in", "/opportunities/post")) : undefined}
    />
  );
}
