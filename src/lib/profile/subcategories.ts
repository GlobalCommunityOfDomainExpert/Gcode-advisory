// The five primary categories and their subcategories (handoff of 2026-12-17; wireframe data/roles.js).

/** Internal keys. `intern` = student / fresher, `startup` = business, `institute` = institution. */
export type Category = "expert" | "intern" | "startup" | "institute" | "investor";

export const SUBCATEGORIES: Record<Category, { group?: string; items: readonly string[] }[]> = {
  intern: [
    {
      items: ["School Student", "College Student", "University Student", "Undergraduate Student", "Postgraduate Student", "Research Scholar", "PhD Scholar", "Graduate", "Fresher", "Intern", "Other"],
    },
  ],
  startup: [
    { group: "Corporate", items: ["Large Corporate", "Multinational Company", "Global Capability Centre (GCC)", "Corporate Business Unit"] },
    { group: "MSME", items: ["Micro Enterprise", "Small Enterprise", "Medium Enterprise", "Manufacturing MSME", "Service MSME", "Trading Business"] },
    {
      group: "Startups & Entrepreneurs",
      items: ["Startup", "Startup Founder", "Co-Founder", "Individual Entrepreneur", "Aspiring Entrepreneur", "Small Business Owner", "Family Business", "Social Entrepreneur"],
    },
    { group: "Other Business", items: ["Other Business Organisation"] },
  ],
  institute: [
    {
      items: ["University", "College", "Government Body", "Government Department", "Government Agency", "Incubation Centre", "Business Incubator", "Startup Accelerator", "Entrepreneurship Development Centre", "NGO", "Non-Profit Organisation", "Research Institution", "Other Institution"],
    },
  ],
  expert: [
    { group: "Consultants", items: ["Business Consultant", "Management Consultant", "Technology Consultant", "Financial Consultant", "HR Consultant", "Independent Consultant"] },
    { group: "Corporate Professionals", items: ["Senior Corporate Professional", "Working Professional", "Industry Professional", "Retired Corporate Professional", "Functional Specialist"] },
    { group: "Experts", items: ["Subject Matter Expert", "Technical Expert", "Industry Expert", "Research Expert", "Domain Specialist"] },
    { group: "Advisors & Mentors", items: ["Business Advisor", "Startup Advisor", "Industry Mentor", "Business Mentor", "Career Mentor", "Leadership Coach", "Professional Coach"] },
    { group: "Tech Geeks", items: ["Software Developer", "IT Professional", "AI Specialist", "Data Specialist", "Cybersecurity Specialist", "Technology Enthusiast", "Product Developer", "Engineer"] },
    { group: "Other Expert", items: ["Other Expert"] },
  ],
  investor: [
    { group: "Angel Investors", items: ["Individual Angel Investor", "Lead Angel Investor", "Angel Investor Network", "Angel Investment Group"] },
    { group: "Investment Firms", items: ["Venture Capital Firm", "Private Equity Firm", "Investment Company", "Family Office", "Corporate Investment Firm", "Early-Stage Investment Firm", "Seed Investment Fund", "Other Investment Firm"] },
  ],
};

export const isSubcategoryOf = (category: Category, sub: string) => SUBCATEGORIES[category].some((g) => g.items.includes(sub));

const groupOf = (category: Category, sub: string) => SUBCATEGORIES[category].find((g) => g.items.includes(sub))?.group;

/** People, not organisations: no account owner step, and their own name and photo on Basic info. */
const SOLO = new Set(["Individual Entrepreneur", "Aspiring Entrepreneur", "Individual Angel Investor", "Lead Angel Investor"]);

/** An organisation account is managed by one person, whose details are private. True until a solo subcategory is chosen. */
export const isOrganisation = (category: Category, sub: string) => (category === "startup" || category === "institute" || category === "investor") && !SOLO.has(sub);

/** Gets the Founders & funding step. */
export const isStartupSubcategory = (category: Category, sub: string) => category === "startup" && groupOf("startup", sub) === "Startups & Entrepreneurs";

const PROGRAMME_SUBS = new Set(["Government Body", "Government Department", "Government Agency", "Incubation Centre", "Business Incubator", "Startup Accelerator", "Entrepreneurship Development Centre", "NGO", "Non-Profit Organisation"]);

/** Gets the Programmes & support step. */
export const runsProgrammes = (category: Category, sub: string) => category === "institute" && PROGRAMME_SUBS.has(sub);
