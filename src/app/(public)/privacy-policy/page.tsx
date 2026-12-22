import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How GCODE collects, uses and protects your information.",
};

export default function Page() {
  return <LegalPage slug="privacy-policy" brand="GCODE" site="https://gcode.in" className="pt-6" />;
}
