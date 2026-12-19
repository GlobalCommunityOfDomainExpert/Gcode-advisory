// The directory beyond experts: shared with the browser (no server imports here).

export const MEMBER_TABS = [
  { key: "experts", label: "Domain Experts", category: "expert" },
  { key: "students", label: "Students & Freshers", category: "intern" },
  { key: "businesses", label: "Businesses", category: "startup" },
  { key: "institutions", label: "Institutions", category: "institute" },
  { key: "investors", label: "Investors", category: "investor" },
  { key: "bookmarks", label: "Bookmarks", category: null },
] as const;

export type MemberTab = (typeof MEMBER_TABS)[number]["key"];

export interface MemberCard {
  id: string;
  category: string;
  name: string;
  imageUrl: string | null;
  title: string;
  location: string;
  pitch: string;
  /** A few words for the card: skills, industry, what they are open to. */
  chips: string[];
  verified: boolean;
  bookmarked: boolean;
}

export interface MemberProfile extends MemberCard {
  facts: { label: string; value: string; link?: boolean }[];
  tags: { label: string; values: string[] }[];
  career: { title: string; org: string; period: string; desc: string }[];
  education: { institution: string; degree: string; period: string }[];
  projects: { title: string; desc: string; link: string }[];
  /** Is there anything to show after "Get in touch"? */
  contactable: boolean;
  /** Experts are booked from their own page. */
  expertSlug: string | null;
}

export interface MemberContact {
  contacts: { name: string; role: string; email: string; phone: string }[];
}
