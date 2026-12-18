import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSessionUser, isAdmin } from "@/server/auth/session";
import { organisationService } from "@/server/modules/organisation/organisation.service";
import { ReviewList } from "./review-list";

export const metadata: Metadata = { title: "Verification requests" };

export default async function VerificationsPage() {
  const user = await getSessionUser();
  if (!user || !isAdmin(user)) notFound();
  return <ReviewList initial={await organisationService.pendingVerifications()} />;
}
