// Every field of every profile step, from the wireframe's tabs. The editor draws them, the server validates and stores
// them, and the public profile shows them, all from this one table. Which of them are required is in ./rules.

import { DOMAINS } from "./options";
import { isOrganisation, isStartupSubcategory, type Category } from "./subcategories";
import type { StepId } from "./rules";

export type FieldKind = "text" | "area" | "number" | "url" | "email" | "tel" | "select" | "chips" | "file" | "check";

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  max?: number;
  options?: readonly string[];
  placeholder?: string;
  hint?: string;
  /** Company or institution type-ahead. */
  finder?: "company" | "school";
  /** Never leaves the owner (and GCODE's reviewers). */
  private?: boolean;
  /** File inputs: accepted types. */
  accept?: string;
}

type Extra = Omit<FieldDef, "key" | "label" | "kind">;
const field = (kind: FieldKind, key: string, label: string, extra: Extra = {}): FieldDef => ({ key, label, kind, ...extra });
const text = (key: string, label: string, extra?: Extra) => field("text", key, label, { max: 150, ...extra });
const area = (key: string, label: string, max: number, extra?: Extra) => field("area", key, label, { max, ...extra });
const num = (key: string, label: string, extra?: Extra) => field("number", key, label, { max: 6, ...extra });
const link = (key: string, label: string, extra?: Extra) => field("url", key, label, { max: 300, placeholder: "https://", ...extra });
const mail = (key: string, label: string, extra?: Extra) => field("email", key, label, { max: 254, ...extra });
const tel = (key: string, label: string, extra?: Extra) => field("tel", key, label, { max: 20, placeholder: "+91 …", ...extra });
const pick = (key: string, label: string, options: readonly string[], extra?: Extra) => field("select", key, label, { options, ...extra });
const chips = (key: string, label: string, options: readonly string[], extra?: Extra) => field("chips", key, label, { options, ...extra });
const file = (key: string, label: string, hint: string, accept: string, extra?: Extra) => field("file", key, label, { hint, accept, ...extra });

const IMAGE = "image/png,image/jpeg";
const PDF = "application/pdf";
const INDUSTRIES = DOMAINS.filter((d) => d !== "Others");

export const BIZ_STAGES = ["Idea", "Prototype / MVP", "Early revenue", "Growth", "Scale-up"] as const;
export const INVEST_STAGES = ["Idea", "Pre-seed", "Seed", "Series A", "Series B+", "Growth"];
export const LOOKING_FOR = ["Internship", "Job", "Mentoring", "Projects", "Volunteering"];

const ORG_REG_LABEL: Partial<Record<Category, string>> = {
  startup: "CIN / GSTIN / Udyam number",
  institute: "AISHE / NAAC / NGO Darpan ID",
  investor: "SEBI or company registration number",
};

const ORG_NAME: Partial<Record<Category, { key: string; label: string; logo: string }>> = {
  startup: { key: "bizName", label: "Business / Company name", logo: "Business logo" },
  institute: { key: "instName", label: "Institution name", logo: "Institution logo" },
  investor: { key: "invName", label: "Investor / Firm name", logo: "Logo" },
};

export function fieldsFor(category: Category, sub: string, step: StepId): FieldDef[] {
  const org = isOrganisation(category, sub);
  const startup = isStartupSubcategory(category, sub);
  switch (step) {
    case "basic": {
      const name = ORG_NAME[category];
      return org && name
        ? [text(name.key, name.label, { hint: "Shown on your public profile." }), file("logo", name.logo, "Square, JPG or PNG, up to 5 MB", IMAGE)]
        : [text("fullName", "Full name", { max: 100, hint: "Shown on your public profile." }), file("photo", "Profile photo", "Square, JPG or PNG, up to 5 MB", IMAGE)];
    }
    case "expertise":
      return [
        chips("domains", "Primary domains", DOMAINS, { hint: "Select all that apply." }),
        text("currentTitle", "Current title", { max: 120, placeholder: "e.g. Head of Strategy" }),
        chips("skills", "Skills & tools", []),
        text("location", "City", { max: 120, placeholder: "e.g. Bengaluru" }),
        num("years", "Total years of experience", { max: 2, placeholder: "e.g. 12" }),
        link("linkedin", "LinkedIn", { placeholder: "https://linkedin.com/in/…" }),
        text("languages", "Languages", { placeholder: "e.g. English, Hindi" }),
        chips("expServes", "Industries you’ve served", INDUSTRIES),
        file("credential", "Credential proof (for verification)", "Certificate or employment proof, PDF", PDF, { private: true }),
      ];
    case "about":
      return [
        area("bio", "Bio", 600, { placeholder: "Tell people about your background and what you care about." }),
        area("pitch", "Elevator pitch", 300, { placeholder: "A 30-second summary of who you are and what you offer." }),
      ];
    case "profile":
      return [
        text("currentTitle", "Current title", { max: 120, placeholder: "e.g. Final-year B.Tech student" }),
        text("location", "City", { max: 120, placeholder: "e.g. Pune" }),
        text("college", "College / University", { finder: "school", placeholder: "Start typing, e.g. Delhi" }),
        text("course", "Course", { placeholder: "e.g. B.Tech, Computer Science" }),
        num("gradYear", "Graduation year", { max: 4, placeholder: "e.g. 2027" }),
        chips("lookingFor", "What are you looking for?", LOOKING_FOR),
        pick("availability", "Availability", ["Immediately", "Within a month", "After exams", "Part-time only", "Weekends only"]),
        chips("skills", "Skills & tools", []),
        area("bio", "Bio", 600, { placeholder: "Tell people about yourself." }),
        area("pitch", "Elevator pitch", 300),
        file("resume", "Résumé", "PDF, up to 5 MB", PDF),
        link("linkedin", "LinkedIn", { placeholder: "https://linkedin.com/in/…" }),
        link("github", "GitHub / portfolio"),
        text("languages", "Languages", { placeholder: "e.g. English, Hindi, Marathi" }),
      ];
    case "poc":
      return [
        text("pocName", "Your name", { max: 100, private: true }),
        text("pocDesig", "Designation", { max: 100, private: true, placeholder: "e.g. Director, Registrar, Founder" }),
        text("pocDept", "Department", { max: 100, private: true }),
        tel("pocPhone", "Mobile", { private: true }),
        mail("pocEmail", "Work email", { private: true }),
        field("check", "pocAuth", "I’m authorised to represent this organisation on GCODE.", { private: true }),
        text("backupName", "Backup admin name", { max: 100, private: true }),
        mail("backupEmail", "Backup admin email", { private: true }),
        text("regNo", ORG_REG_LABEL[category] ?? "Registration number", { max: 60, private: true, hint: "With the proof below, earns the Verified badge after review." }),
        file("proof", "Proof document", "Registration certificate or authorisation letter, PDF", PDF, { private: true }),
      ];
    case "company":
      return [
        ...(org ? [] : [file("logo", "Business logo", "Square, JPG or PNG", IMAGE), text("bizName", "Business / Company name", { placeholder: "e.g. PaySprint Technologies" })]),
        pick("industry", "Industry / Sector", DOMAINS),
        pick("bizSize", "Company size", ["1–10", "11–50", "51–200", "201–1,000", "1,000+"]),
        num("bizYear", "Year established", { max: 4, placeholder: "e.g. 2021" }),
        link("domain", "Website", { placeholder: "https://yourbusiness.com" }),
        area("products", startup ? "Product / service" : "Products and services", 400),
        text("location", "Business locations", { max: 120, placeholder: "City, Country" }),
        link("linkedin", "LinkedIn page", { placeholder: "https://linkedin.com/company/…" }),
        pick("turnover", "Annual turnover", ["Pre-revenue", "Under ₹1 Cr", "₹1–10 Cr", "₹10–50 Cr", "₹50–250 Cr", "Above ₹250 Cr"], { private: true }),
      ];
    case "pitch":
      return [
        area("pitch", startup ? "Business idea / description" : "Business description", 300, { hint: "Keep it to a few sentences." }),
        area("needs", startup ? "Current challenges and requirements" : "Current business requirements", 300),
        chips("bizCollab", "Areas for collaboration", ["Funding", "Talent", "Technology", "Customer access", "Production / manufacturing", "Marketing", "Research", "Training", "Mentoring", "Partnerships"]),
      ];
    case "founder":
      return [
        pick("stage", "Startup stage", BIZ_STAGES),
        area("founders", "Founder details", 400, { placeholder: "Who the founders are and their background." }),
        text("fundNeed", "Funding requirements", { placeholder: "e.g. ₹2 Cr seed round, or “Not seeking funding”" }),
        file("deck", "Pitch deck", "PDF, up to 10 MB", PDF),
      ];
    case "info":
      return [
        link("website", "Institution website"),
        text("location", "Location", { max: 120, placeholder: "City, Country" }),
        area("about", "About the institution", 800),
        num("studentCount", "Students / incubatees"),
        num("estYear", "Year established", { max: 4 }),
        file("banner", "Banner", "Recommended 1200 × 300, JPG or PNG", IMAGE),
        area("departments", "Key departments", 300),
        area("areas", "Areas of education / research", 400),
        area("facilities", "Facilities and infrastructure", 400),
      ];
    case "collab":
      return [
        area("collabInt", "Industry collaboration interests", 400, { placeholder: "Internships, live projects, guest lectures, research partnerships…" }),
        area("innovation", "Startup and innovation activities", 400),
        file("brochure", "Institution profile / brochure", "PDF, up to 10 MB", PDF),
      ];
    case "programmes":
      return [
        area("programmes", "Programmes and schemes", 400, { placeholder: "Name and one line on each programme, scheme or fund." }),
        area("support", "Facilities and support activities", 400),
        text("opArea", "Areas of operation", { placeholder: "States, regions or sectors you work in" }),
      ];
    case "contact":
      return [text("cName", "Contact person", { max: 100 }), text("cDesig", "Designation", { max: 100 }), mail("cEmail", "Contact email"), tel("cPhone", "Contact phone")];
    case "invinfo":
      return [
        ...(org ? [] : [text("invName", "Investor / Firm name")]),
        text("invContact", "Contact person", { max: 100 }),
        link("invWebsite", "Website"),
        mail("invEmail", "Contact email"),
        tel("invPhone", "Contact phone"),
        text("invDesig", "Designation", { max: 100, placeholder: "e.g. Partner, Angel investor" }),
        text("location", "Based in", { max: 120, placeholder: "City, Country" }),
        link("linkedin", "LinkedIn"),
        text("sebi", "SEBI registration no.", { max: 60 }),
        pick("investing", "Investing now?", ["Actively investing", "Selectively", "Not at the moment"]),
        ...(org ? [] : [file("logo", "Logo", "Square, JPG or PNG", IMAGE)]),
        area("invExp", "Investment experience", 400),
      ];
    case "invfocus":
      return [
        chips("invInd", "Industries of interest", INDUSTRIES),
        chips("invStage", "Business stages supported", INVEST_STAGES),
        text("invGeo", "Investment geographical focus", { placeholder: "e.g. India, Southeast Asia" }),
        text("invRange", "Typical investment range", { placeholder: "e.g. ₹50 lakh – ₹5 Cr" }),
        chips("invPref", "Funding preferences", ["Equity", "Convertible note", "Venture debt", "Grant", "Revenue share", "Follow-on reserve"]),
        area("invPortfolio", "Portfolio / previous investments", 400),
      ];
    // journey, projects, team and services are lists with their own editors
    default:
      return [];
  }
}

/** Keys held as a list of picked values. */
export const PICK_LISTS = ["domains", "skills", "expServes", "lookingFor", "bizCollab", "invInd", "invStage", "invPref"] as const;
