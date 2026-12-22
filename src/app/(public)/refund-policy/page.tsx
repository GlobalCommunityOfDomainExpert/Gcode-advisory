import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy",
  description: "Refund and cancellation terms for registrations and payments made through GCODE.",
};

export default function Page() {
  return <LegalPage slug="refund-policy" brand="GCODE" site="https://gcode.in" className="pt-6" />;
}
