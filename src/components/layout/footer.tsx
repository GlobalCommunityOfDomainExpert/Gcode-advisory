import Link from "next/link";
import { Wordmark } from "./wordmark";

interface FooterLink {
  label: string;
  href: string;
  /** A page of gcode.in (or Events) rather than of this app: a plain link, since <Link> would put /advisory in front. */
  site?: boolean;
}

const LINK = "text-small text-text-secondary hover:text-text-primary";

/**
 * The GCODE site's own pages, served on the same domain (gcode.in, uat.gcode.in), so root paths reach them. gcode.in's home
 * sends signed-in people to Advisory unless the link says ?via= (its other pages always show).
 */
const POLICIES = "https://www.gcode.in/ords/r/gcode2/gcode";
const EXPLORE: FooterLink[] = [
  { label: "GCODE home", href: "/?via=footer", site: true },
  { label: "GCODE Events", href: "/events", site: true },
  {
    label: "Solution Architecture",
    href: "/solution-architecture",
    site: true,
  },
  { label: "About Advisory", href: "/about-advisory", site: true },
];
const AUDIENCES: FooterLink[] = [
  { label: "Startups & MSMEs", href: "/for-startups", site: true },
  { label: "Institutions", href: "/for-institutions", site: true },
  { label: "Domain Experts", href: "/for-experts", site: true },
  { label: "Interns & Freshers", href: "/for-interns", site: true },
  { label: "Partners", href: "/for-partners", site: true },
  { label: "Investors", href: "/for-investors", site: true },
];

function FooterLinkGroup({
  title,
  links,
}: {
  title: string;
  links: FooterLink[];
}) {
  return (
    <div>
      <p className="text-small text-text-secondary mb-2 font-semibold tracking-wide uppercase">
        {title}
      </p>
      <ul className="space-y-1">
        {links.map((link) => (
          <li key={link.label}>
            {link.site ? (
              <a href={link.href} className={LINK}>
                {link.label}
              </a>
            ) : (
              <Link href={link.href} className={LINK}>
                {link.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer({ className = "mt-20" }: { className?: string }) {
  return (
    <footer
      className={`border-border-light bg-surface-light border-t ${className}`}
    >
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-8 sm:flex-row sm:justify-between">
          <div className="max-w-xs space-y-3">
            <Wordmark dark />
            <p className="text-small text-text-secondary">
              Connecting the GCODE community through mentoring and shared
              problem-solving.
            </p>
          </div>

          <div className="flex flex-wrap gap-8 sm:gap-16">
            <FooterLinkGroup title="Explore GCODE" links={EXPLORE} />
            <FooterLinkGroup title="GCODE for" links={AUDIENCES} />
            <FooterLinkGroup
              title="Company"
              links={[
                { label: "Find an expert", href: "/directory" },
                {
                  label: "Contact Us",
                  href: "mailto:connect@gcode.in",
                  site: true,
                },
              ]}
            />
            <FooterLinkGroup
              title="Legal"
              links={[
                {
                  label: "Privacy",
                  href: `${POLICIES}/privacy-policy`,
                  site: true,
                },
                {
                  label: "Terms of Service",
                  href: `${POLICIES}/terms-of-services`,
                  site: true,
                },
                {
                  label: "Cancellation & Refunds",
                  href: `${POLICIES}/cancellation-and-refunds-policy`,
                  site: true,
                },
              ]}
            />
          </div>
        </div>
      </div>

      <div className="border-border-light border-t px-4 py-4 sm:px-6 lg:px-8">
        <p className="text-small text-text-secondary text-center">
          © {new Date().getFullYear()} GCODE. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
