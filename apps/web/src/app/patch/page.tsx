import type { Metadata } from "next";
import { PatchPanel, type PatchSuiteInput } from "../../components/patch-panel";
import { PageHeader } from "../../components/ui";
import { BASELINE, getSuites } from "../../lib/data";

export const metadata: Metadata = { title: "Patch" };

export default function PatchPage() {
  const suites: PatchSuiteInput[] = getSuites().map((suite) => ({
    id: suite.id,
    name: suite.name,
    cases: suite.cases.map((c) => ({
      id: c.id,
      ...(c.strategy !== undefined ? { strategy: c.strategy } : {}),
      trace: c.trace,
      baseline: c.baseline,
      expect: c.expectations as NonNullable<PatchSuiteInput["cases"][number]["expect"]>
    }))
  }));
  return (
    <>
      <PageHeader
        title="A/B auto-patch"
        description={`Propose rule-based patches for a suite, apply them to the current traces, and compare arm A with arm B against the ${BASELINE} baseline.`}
      />
      <div className="panel padded patch-disclosure" role="note">
        Patches are rule-based rewrites of deterministic mock traces. They do not edit a real agent&apos;s prompt or code.
      </div>
      <PatchPanel suites={suites} />
    </>
  );
}
