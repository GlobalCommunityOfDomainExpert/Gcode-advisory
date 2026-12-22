import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description: "The terms that apply when you use GCODE, register for an event or purchase a ticket.",
};

export default function Page() {
  return <LegalPage slug="terms-and-conditions" brand="GCODE" site="https://gcode.in" className="pt-6" />;
}
