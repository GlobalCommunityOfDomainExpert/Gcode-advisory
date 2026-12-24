// The filters on each directory tab. Choices come from the profile's own field table, so they never drift from the editor.
import { fieldsFor } from "../../../lib/profile/fields";
import type { StepId } from "../../../lib/profile/rules";
import { SUBCATEGORIES, type Category } from "../../../lib/profile/subcategories";
import { MEMBER_TABS, type MemberTab } from "./members.types";

export interface MemberFilter {
  key: string;
  label: string;
  options: string[];
  /** `list`: the profile holds several values and any one may match. `text`: a single value. */
  match: "text" | "list" | "location" | "category";
}

function fromField(category: Category, sub: string, step: StepId, key: string, label: string): MemberFilter {
  const def = fieldsFor(category, sub, step).find((d) => d.key === key)!;
  return { key, label, options: [...(def.options ?? [])], match: def.kind === "chips" ? "list" : "text" };
}

const type = (category: Category): MemberFilter => ({ key: "subcategory", label: "Type", options: SUBCATEGORIES[category].flatMap((g) => [...g.items]), match: "text" });

const BY_CATEGORY: Partial<Record<Category, MemberFilter[]>> = {
  intern: [type("intern"), fromField("intern", "", "profile", "lookingFor", "Looking for"), fromField("intern", "", "profile", "availability", "Availability")],
  startup: [
    type("startup"),
    fromField("startup", "Startup", "company", "industry", "Industry"),
    fromField("startup", "Startup", "founder", "stage", "Stage"),
    fromField("startup", "Startup", "pitch", "bizCollab", "Open to"),
  ],
  institute: [type("institute")],
  investor: [type("investor"), fromField("investor", "", "invfocus", "invInd", "Invests in"), fromField("investor", "", "invfocus", "invStage", "Stage supported")],
};

/** `locations` are the ones published profiles on this tab actually have. */
export function filtersFor(tab: MemberTab, locations: string[]): MemberFilter[] {
  const category = MEMBER_TABS.find((t) => t.key === tab)!.category;
  if (!category) {
    const kinds = MEMBER_TABS.flatMap((t) => (t.category ? [t.label] : []));
    return [{ key: "kind", label: "Category", options: kinds, match: "category" }];
  }
  return [...(BY_CATEGORY[category] ?? []), { key: "location", label: "Location", options: locations, match: "location" }];
}
