import type { Metadata } from "next";
import { GeneratePanel } from "../../components/generate-panel";
import { PageHeader } from "../../components/ui";

export const metadata: Metadata = { title: "Generate" };

export default function GeneratePage() {
  return (
    <>
      <PageHeader
        title="Adversarial generator"
        description="Generate deterministic adversarial scenarios for a demo agent and see the gate result for each case."
      />
      <GeneratePanel />
    </>
  );
}
