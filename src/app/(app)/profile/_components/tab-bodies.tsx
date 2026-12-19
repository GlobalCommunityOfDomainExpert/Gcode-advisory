"use client";

import { Banner, FormField, UploadZone } from "@/components/molecules";
import { Checkbox, Input } from "@/components/atoms";
import { subcategoryOf } from "@/lib/profile/config";
import { fieldsFor, type FieldDef } from "@/lib/profile/fields";
import { requiredKeys } from "@/lib/profile/rules";
import { isOrganisation, SUBCATEGORIES } from "@/lib/profile/subcategories";
import { ROLE_LABEL, type ContactItem, type CareerItem, type DayOff, type EducationItem, type FileKind, type ProfileDoc, type ProfileLists, type ProjectItem, type SectionId, type Service } from "@/lib/profile/types";
import { ChipGroup, Grid2, GroupLabel, ListEditor, SelectField, SkillsField, TextAreaField, TextField } from "./fields";
import { FinderField } from "./finder-field";
import { OwnerExtras } from "./owner-extras";
import { EngagementChooser, ServicesTab } from "./services-tab";

export interface TabContext {
  doc: ProfileDoc;
  setField: (key: string, value: string) => void;
  setList: <K extends keyof ProfileLists>(key: K, rows: ProfileLists[K]) => void;
  setServices: (next: Service[]) => void;
  setDaysOff: (next: DayOff[]) => void;
  upload: (kind: FileKind, file: File) => void;
  uploading: FileKind | null;
  uploadError: { kind: FileKind; message: string } | null;
  /** Replaces the working copy with what the server has (after an ownership transfer request). */
  reload: (next: ProfileDoc) => void;
}

const blankCareer: CareerItem = { title: "", org: "", period: "", desc: "" };
const blankEducation: EducationItem = { institution: "", degree: "", period: "" };
const blankProject: ProjectItem = { title: "", desc: "", link: "" };
const blankContact: ContactItem = { name: "", role: "", email: "", phone: "" };

export function TabBody({ section, ctx }: { section: SectionId; ctx: TabContext }) {
  const { doc, setField, setList } = ctx;
  const f = (k: string) => doc.fields[k] ?? "";
  const sub = subcategoryOf(doc);
  const organisation = isOrganisation(doc.role, sub);

  // the same list the publish rules check, so the asterisks can never disagree with them
  const needed = new Set(requiredKeys(doc.role, sub, section));

  /** One entry of the field table (lib/profile/fields). */
  const control = (def: FieldDef) => {
    const id = `f-${def.key}`;
    const value = f(def.key);
    const set = (v: string) => setField(def.key, v);
    const required = needed.has(def.key);
    switch (def.kind) {
      case "file": {
        const kind = def.key as FileKind;
        return (
          <UploadZone
            label={def.label}
            required={required}
            hint={def.hint ?? ""}
            accept={def.accept ?? ""}
            fileName={doc.files[kind]?.name}
            uploading={ctx.uploading === kind}
            disabled={ctx.uploading !== null}
            error={ctx.uploadError?.kind === kind ? ctx.uploadError.message : undefined}
            onSelect={(file) => ctx.upload(kind, file)}
          />
        );
      }
      case "chips": {
        if (def.key === "skills") return <SkillsField required={required} skills={doc.lists.skills} onChange={(s) => setList("skills", s)} />;
        const list = def.key as "domains" | "expServes" | "lookingFor" | "bizCollab" | "invInd" | "invStage" | "invPref";
        const picked = doc.lists[list];
        return (
          <ChipGroup
            id={id}
            label={def.label}
            required={required}
            hint={def.hint}
            options={[...(def.options ?? [])]}
            selected={picked}
            onToggle={(v) => setList(list, picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v])}
          />
        );
      }
      case "area":
        return <TextAreaField required={required} id={id} label={def.label} rows={3} max={def.max ?? 400} value={value} onChange={set} placeholder={def.placeholder} hint={def.hint} />;
      case "select":
        return <SelectField required={required} id={id} label={def.label} options={[...(def.options ?? [])]} value={value} onChange={set} />;
      case "check":
        return <Checkbox required={required} id={id} label={def.label} checked={value === "yes"} onChange={(e) => set(e.target.checked ? "yes" : "")} />;
      default:
        if (def.finder) return <FinderField required={required} id={id} kind={def.finder} label={def.label} value={value} onChange={set} placeholder={def.placeholder} />;
        return (
          <TextField
            id={id}
            label={def.label}
            required={required}
            type={def.kind}
            value={value}
            maxLength={def.max}
            placeholder={def.placeholder}
            hint={def.hint}
            onChange={(v) => set(def.kind === "number" ? v.replace(/[^\d]/g, "") : v)}
          />
        );
    }
  };
  const generic = () =>
    fieldsFor(doc.role, sub, section).map((def) => <div key={def.key}>{control(def)}</div>);

  switch (section) {
    case "basic":
      return (
        <div className="space-y-5">
          {generic()}
          <Grid2>
            <FormField label="Primary category" htmlFor="f-role" hint="Chosen at sign-up.">
              <Input id="f-role" value={ROLE_LABEL[doc.role]} disabled readOnly />
            </FormField>
            <SelectField required id="f-subcategory" label="Subcategory" options={SUBCATEGORIES[doc.role].flatMap((g) => [...g.items])} value={sub} onChange={(v) => setField("subcategory", v)} />
          </Grid2>
          {sub.startsWith("Other") && <TextField id="f-subcategoryOther" label="Please specify (optional)" value={f("subcategoryOther")} maxLength={100} onChange={(v) => setField("subcategoryOther", v)} />}
          <Banner tone="info">
            {organisation ? (
              <>Your own name, email and phone are <b>not part of this page</b>. They stay private under Account owner.</>
            ) : (
              <>Your <b>email and phone are private</b>: they’re never shown on your profile.</>
            )}
          </Banner>
        </div>
      );

    case "expertise":
      return (
        <div className="space-y-5">
          <EngagementChooser value={f("engagement")} onChange={(v) => setField("engagement", v)} />
          {generic()}
        </div>
      );

    case "poc":
      return (
        <div className="space-y-5">
          <Banner tone="info">
            You manage this organisation’s account. These details are <b>private</b>: GCODE uses them to reach and verify you.
          </Banner>
          {generic()}
          <OwnerExtras ctx={ctx} />
        </div>
      );

    case "journey":
      return (
        <div className="space-y-6">
          <div className="space-y-2">
            <GroupLabel>Career journey</GroupLabel>
            <ListEditor
              name="career"
              entryTitle="Role"
              rows={doc.lists.career}
              blank={blankCareer}
              addLabel="Add role"
              onChange={(r) => setList("career", r)}
              fields={[
                { key: "title", label: "Job title", placeholder: "e.g. Senior Consultant", max: 120 },
                { key: "org", label: "Company", placeholder: "Start typing, e.g. Infosys", max: 120, finder: "company" },
                { key: "period", label: "Period", placeholder: "e.g. 2019 – Present", wide: true, max: 60 },
                { key: "desc", label: "What you did", placeholder: "Key responsibilities and outcomes", area: true, wide: true, max: 500 },
              ]}
            />
          </div>
          <div className="space-y-2">
            <GroupLabel>Education journey</GroupLabel>
            <ListEditor
              name="education"
              entryTitle="Education"
              rows={doc.lists.education}
              blank={blankEducation}
              addLabel="Add education"
              onChange={(r) => setList("education", r)}
              fields={[
                { key: "institution", label: "Institution", placeholder: "Start typing, e.g. IIT", max: 150, finder: "school" },
                { key: "degree", label: "Degree / course", placeholder: "e.g. B.Tech, Computer Science", max: 120 },
                { key: "period", label: "Period", placeholder: "e.g. 2015 – 2019", wide: true, max: 60 },
              ]}
            />
          </div>
        </div>
      );

    case "services":
      return (
        <ServicesTab
          engagement={f("engagement")}
          services={doc.services}
          daysOff={doc.daysOff}
          payoutSet={doc.payoutSet}
          paymentsEnabled={doc.paymentsEnabled}
          onEngagement={(v) => setField("engagement", v)}
          onServices={ctx.setServices}
          onDaysOff={ctx.setDaysOff}
        />
      );

    case "projects":
      return (
        <ListEditor
          name="projects"
          entryTitle="Project"
          rows={doc.lists.projects}
          blank={blankProject}
          addLabel="Add project"
          onChange={(r) => setList("projects", r)}
          fields={[
            { key: "title", label: "Project title", placeholder: "e.g. Student portfolio site", wide: true, max: 120 },
            { key: "desc", label: "Description", placeholder: "What it does and what you built", area: true, wide: true, max: 500 },
            { key: "link", label: "Link to the project", placeholder: "https://", type: "url", wide: true, max: 300 },
          ]}
        />
      );

    case "team":
      return (
        <ListEditor
          name="contacts"
          entryTitle="Contact"
          rows={doc.lists.contacts}
          blank={blankContact}
          addLabel="Add team member"
          max={10}
          onChange={(r) => setList("contacts", r)}
          fields={[
            { key: "name", label: "Name", placeholder: "Full name", max: 100 },
            { key: "role", label: "Role", placeholder: "e.g. Co-founder & CEO", max: 100 },
            { key: "email", label: "Email", placeholder: "name@company.com", type: "email", max: 254 },
            { key: "phone", label: "Phone", placeholder: "+91 …", type: "tel", max: 20 },
          ]}
        />
      );

    default:
      return <div className="space-y-5">{generic()}</div>;
  }
}
