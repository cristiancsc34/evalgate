"use client";

import { useMemo, useState } from "react";
import {
  applyPatch,
  evaluatePatches,
  PATCHES,
  type PatchCase,
  type PatchCandidateResult
} from "@evalgate/engine";
import { StepList } from "./step-list";

export interface PatchSuiteInput {
  id: string;
  name: string;
  cases: PatchCase[];
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const signed = (v: number): string => `${v > 0 ? "+" : ""}${v}`;

export function PatchPanel({ suites }: { suites: PatchSuiteInput[] }) {
  const [suiteId, setSuiteId] = useState(suites.find((s) => s.id === "support-prompt-change")?.id ?? suites[0]?.id ?? "");
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const suite = suites.find((s) => s.id === suiteId) ?? suites[0];

  const report = useMemo(
    () => (suite === undefined ? undefined : evaluatePatches({ name: suite.name, baseline: "main", cases: suite.cases })),
    [suite]
  );

  if (suite === undefined || report === undefined) return <p className="empty">No suites available.</p>;

  const all: PatchCandidateResult[] = [...report.candidates, report.combined];
  const selectedId = chosen ?? (report.recommended === "none" ? "combined" : report.recommended);
  const selected = all.find((c) => c.patch.id === selectedId) ?? report.combined;
  const ids = selected.patch.id === "combined" ? PATCHES.map((p) => p.id) : [selected.patch.id];
  const sample = suite.cases.find((c) => selected.fixedCases.includes(c.id)) ?? suite.cases[0];
  const patched = sample === undefined ? undefined : applyPatch(sample, ids);

  return (
    <>
      <section className="panel padded" aria-label="Patch settings">
        <div className="toolbar settings-toolbar">
          <label>
            Suite
            <select value={suite.id} onChange={(e) => { setSuiteId(e.target.value); setChosen(undefined); }}>
              {suites.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
            </select>
          </label>
        </div>
        <p className="panel-note">
          No LLM is used.
          Arm A is the current trace. Arm B is the same trace after the patch. Both arms use the same scorers and the main baseline.
        </p>
      </section>

      <div className="stats browser-stats">
        <div><span>Arm A cases with regressions</span><strong>{report.armA.regressedCases} of {suite.cases.length}</strong><small>pass rate {pct(report.armA.passRate)}, exit code {report.armA.exitCode}</small></div>
        <div><span>Recommended patch</span><strong className="mono">{report.recommended}</strong></div>
        <div><span>Selected arm B</span><strong>{selected.armB.regressedCases} of {suite.cases.length}</strong><small>pass rate {pct(selected.armB.passRate)}, exit code {selected.armB.exitCode}</small></div>
        <div><span>Fixed cases</span><strong>{selected.fixedCases.length}</strong></div>
      </div>

      <section className="panel" aria-label="Candidate patches">
        <div className="panel-heading"><h2>Candidate patches: arm A vs arm B</h2></div>
        <div className="table-wrap">
          <table className="patch-table">
            <thead>
              <tr><th>Patch</th><th>Rule</th><th className="num">Arm B regressions</th><th className="num">Pass rate delta</th><th>Scorer deltas</th><th className="num">Fixed</th></tr>
            </thead>
            <tbody>
              {all.map((c) => (
                <tr key={c.patch.id} className={c.patch.id === report.recommended ? "regressed-row" : ""}>
                  <td>
                    <button type="button" className="row-link" aria-pressed={selected.patch.id === c.patch.id} onClick={() => setChosen(c.patch.id)}>
                      {c.patch.id}
                    </button>
                    {c.patch.id === report.recommended && <span className="badge pass"> recommended</span>}
                  </td>
                  <td className="small patch-rule">{c.patch.rule}</td>
                  <td className="num">{c.armB.regressedCases}</td>
                  <td className="num">{c.passRateDelta >= 0 ? "+" : ""}{pct(c.passRateDelta)}</td>
                  <td className="small scorer-deltas">
                    {Object.entries(c.scorerDeltas).length === 0
                      ? "none"
                      : Object.entries(c.scorerDeltas).map(([scorer, delta]) => <div key={scorer} className="scorer-delta"><code>{scorer}</code> <span>{signed(delta)}</span></div>)}
                  </td>
                  <td className="num">{c.fixedCases.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {sample !== undefined && patched !== undefined && (
        <>
          <div className="section-heading">
            <h2>Case {sample.id}: arm A vs arm B with {selected.patch.id}</h2>
          </div>
          <div className="comparison-grid patch-comparison">
            <StepList trace={sample.trace} label="Arm A: current steps" />
            <StepList trace={patched} label="Arm B: patched steps" />
          </div>
        </>
      )}
    </>
  );
}
