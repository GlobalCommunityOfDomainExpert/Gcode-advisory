import { Bookmark, Building2, GraduationCap, Landmark, TrendingUp, UserRoundSearch, type LucideIcon } from "lucide-react";
import type { MemberTab } from "@/server/modules/members/members.types";
import { SectionBanner } from "../../_components/section-banner";

/** What everyone reads above each directory; only a visitor is offered the way to read more. `href` is that audience's page on the main site, outside this app. */
const HEADINGS: Record<MemberTab, { icon: LucideIcon; title: string; text: string; href?: string; link?: string }> = {
  experts: { icon: UserRoundSearch, title: "Find domain experts", text: "Consultants, professionals, advisors and mentors who have done it before.", href: "/for-experts", link: "Know more about domain experts" },
  students: { icon: GraduationCap, title: "Find students & freshers", text: "Talent ready to work on real problems.", href: "/for-interns", link: "Know more about GCODE for students" },
  businesses: { icon: Building2, title: "Find businesses", text: "Corporates, MSMEs, startups and entrepreneurs looking for talent, advice and partners.", href: "/for-startups", link: "Know more about GCODE for businesses" },
  institutions: { icon: Landmark, title: "Find institutions", text: "Universities, colleges, government bodies, incubators and NGOs open to working together.", href: "/for-institutions", link: "Know more about GCODE for institutions" },
  investors: { icon: TrendingUp, title: "Find investors", text: "Angel investors and investment firms looking for founders to back.", href: "/for-investors", link: "Know more about GCODE for investors" },
  bookmarks: { icon: Bookmark, title: "Your bookmarks", text: "Profiles you saved to come back to." },
};

export function DirectoryHeading({ kind, guest }: { kind: keyof typeof HEADINGS; guest: boolean }) {
  const h = HEADINGS[kind];
  return <SectionBanner icon={h.icon} eyebrow="Directory" title={h.title} text={h.text} more={guest && h.href && h.link ? { href: h.href, label: h.link } : undefined} />;
}
