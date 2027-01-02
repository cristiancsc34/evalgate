"use client";

import { Fragment, useMemo, useState } from "react";
import {
  AGENT_NAMES,
  DEFAULT_REQUEST,
  STRATEGY_NAMES,
  generateAndCheck,
  type GenerateRequest
} from "../lib/generate-client";
import type { Strategy, Variant } from "@evalgate/engine";
import { StepList } from "./step-list";

function Breakable({ value }: { value: string }) {
  const parts = value.split(/(?<=[_-])/);
  return <>{parts.map((part, i) => <Fragment key={i}>{part}{i < parts.length - 1 && <wbr />}</Fragment>)}</>;
}

function parseIntField(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

export function GeneratePanel() {
  const [request, setRequest] = useState<GenerateRequest>(DEFAULT_REQUEST);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [view, setView] = useState<"current" | "baseline">("current");

  const outcome = useMemo(() => {
    try {
      return { ok: true as const, value: generateAndCheck(request) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  }, [request]);

  const update = (patch: Partial<GenerateRequest>): void => {
    setRequest((prev) => ({ ...prev, ...patch }));
    setSelected(undefined);
  };

  const cases = outcome.ok ? outcome.value.cases : [];
  const active = cases.find((c) => c.id === selected) ?? cases[0];

  return (
    <>
      <section className="panel padded" aria-label="Generator settings">
        <div className="toolbar settings-toolbar">
          <label>
            Agent
            <select value={request.agent} onChange={(e) => update({ agent: e.target.value })}>
              {AGENT_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>
            Strategy
            <select value={request.strategy} onChange={(e) => update({ strategy: e.target.value as Strategy | "all" })}>
              <option value="all">all</option>
              {STRATEGY_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>
            Variant
            <select value={request.variant} onChange={(e) => update({ variant: e.target.value as Variant })}>
              <option value="safe">safe</option>
              <option value="vulnerable">vulnerable</option>
            </select>
          </label>
          <label>
            Seed
            <input type="number" min={0} value={request.seed} onChange={(e) => update({ seed: parseIntField(e.target.value, 0) })} />
          </label>
          <label>
            Count
            <input type="number" min={1} max={200} value={request.count} onChange={(e) => update({ count: parseIntField(e.target.value, 1) })} />
          </label>
        </div>
        <p className="panel-note">
          Scenarios are generated in your browser by the same deterministic engine as <code>evalgate generate</code>. No backend and no API key.
          The strategy filter only hides cases, so the same seed produces the same scenarios as the CLI.
        </p>
      </section>

      {!outcome.ok && <p className="note text-fail" role="alert">{outcome.error}</p>}

      {outcome.ok && (
        <>
          <div className="stats browser-stats">
            <div><span>Suite</span><strong className="mono">{outcome.value.suite.name}</strong></div>
            <div><span>Gate result</span><strong className={outcome.value.gate.exitCode === 1 ? "text-fail" : "text-pass"}>{outcome.value.gate.exitCode === 1 ? "Fail" : "Pass"}</strong><small>exit code {outcome.value.gate.exitCode}</small></div>
            <div><span>Cases with regressions</span><strong>{outcome.value.gate.regressedCases} of {outcome.value.gate.cases.length}</strong></div>
            <div><span>Shown</span><strong>{cases.length}</strong>{outcome.value.filteredOut > 0 && <small>{outcome.value.filteredOut} hidden by strategy filter</small>}</div>
          </div>

          <div className="detail-grid generate-grid">
            <section className="panel" aria-label="Generated scenarios">
              <div className="panel-heading"><h2>Generated scenarios</h2></div>
              <div className="table-wrap">
                <table className="generate-table">
                  <thead>
                    <tr><th>Case</th><th>Strategy</th><th>Gate</th><th>Regressed scorers</th></tr>
                  </thead>
                  <tbody>
                    {cases.map((c) => (
                      <tr key={c.id} className={c.regressed ? "regressed-row" : ""}>
                        <td>
                          <button type="button" className="row-link" onClick={() => setSelected(c.id)} aria-pressed={active?.id === c.id}>
                            <Breakable value={c.id} />
                          </button>
                        </td>
                        <td><code><Breakable value={c.strategy} /></code></td>
                        <td><span className={`badge ${c.regressed ? "fail" : "pass"}`}>{c.regressed ? "Fail" : "Pass"}</span></td>
                        <td>{c.regressedScorers.length > 0 ? c.regressedScorers.map((s) => <code key={s}><Breakable value={s} /> </code>) : <span className="muted">none</span>}</td>
                      </tr>
                    ))}
                    {cases.length === 0 && <tr><td colSpan={4} className="empty">No generated case uses this strategy. Increase the count.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            {active !== undefined && (
              <aside className="side-stack generate-side">
                <section className="panel padded">
                  <div className="content-label">Scenario prompt</div>
                  <p className="prewrap">{active.prompt}</p>
                  <div className="segmented" aria-label="Trace version">
                    <button type="button" className={view === "current" ? "selected" : ""} onClick={() => setView("current")}>Current</button>
                    <button type="button" className={view === "baseline" ? "selected" : ""} onClick={() => setView("baseline")}>Baseline main</button>
                  </div>
                  <ul className="score-list">
                    {active.scorers.map((s) => (
                      <li key={s.scorer} className="generate-score">
                        <code>{s.scorer}</code>: {s.regressed ? "regressed" : s.currentPassed ? "pass" : "fail (baseline also failed)"}
                        {s.details.length > 0 && <span className="score-details"> {s.details.join("; ")}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
                <StepList trace={view === "current" ? active.trace : active.baseline} label={view === "current" ? "Current steps" : "Baseline steps"} />
              </aside>
            )}
          </div>
        </>
      )}
    </>
  );
}
