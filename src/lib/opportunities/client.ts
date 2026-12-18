import { v1Request, v1RequestPage } from "@/lib/api/client";
import type {
  ApplicantProfile,
  ApplicationAction,
  ApplicationStatus,
  ApplicationView,
  ApplyPreview,
  CityItem,
  CloseReason,
  LookupItem,
  ManagedOpportunity,
  MyApplication,
  OpportunityDetail,
  OpportunityInputDraft,
  PostAction,
  RejectReason,
} from "@/server/modules/opportunities/opportunities.schemas";
import { CONSENT_VERSION } from "@/server/modules/opportunities/opportunities.schemas";

// The browser's calls to /api/v1/opportunities and /api/v1/lookups. v1Request / v1RequestPage unwrap { data } and
// { data, page } and throw ApiError (with the error code) on { error }.

export const opportunitiesApi = {
  detail: (id: number) => v1Request<OpportunityDetail>(`/opportunities/${id}`, { cache: "no-store" }),

  applyPreview: (id: number) => v1Request<ApplyPreview>(`/opportunities/${id}/apply-preview`, { cache: "no-store" }),

  apply: (id: number, p: { sharePhone: boolean; consentVersion?: string }) =>
    v1Request<MyApplication>(`/opportunities/${id}/apply`, {
      method: "POST",
      body: { consent: true, consentVersion: p.consentVersion ?? CONSENT_VERSION, sharePhone: p.sharePhone, source: "BROWSE" },
    }),

  create: (input: OpportunityInputDraft) => v1Request<ManagedOpportunity>("/opportunities", { method: "POST", body: input }),

  update: (id: number, input: OpportunityInputDraft) =>
    v1Request<ManagedOpportunity>(`/opportunities/${id}`, { method: "PATCH", body: input }),

  setStatus: (id: number, action: PostAction, closeReason?: CloseReason) =>
    v1Request<ManagedOpportunity>(`/opportunities/${id}/status`, { method: "POST", body: { action, closeReason } }),

  applications: (id: number, status: ApplicationStatus | undefined, offset = 0) =>
    v1RequestPage<ApplicationView>(`/opportunities/${id}/applications`, { query: { status, offset, limit: 25 }, cache: "no-store" }),

  setApplicationStatus: (id: number, appId: number, action: ApplicationAction, rejectReason?: RejectReason) =>
    v1Request<ApplicationView>(`/opportunities/${id}/applications/${appId}/status`, { method: "POST", body: { action, rejectReason } }),

  applicantProfile: (id: number, appId: number) =>
    v1Request<ApplicantProfile>(`/opportunities/${id}/applications/${appId}/profile`, { cache: "no-store" }),

  searchSkills: (q: string) => v1Request<LookupItem[]>("/lookups/skills", { query: { q } }),

  searchCities: (q: string) => v1Request<CityItem[]>("/lookups/cities", { query: { q } }),
};
