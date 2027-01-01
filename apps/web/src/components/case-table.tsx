"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useState } from "react";

export interface CaseRow {
  id: string;
  href: string;
  strategy: string;
  prompt: string;
  steps: number;
  tokens: string;
  cost: string;
  latency: string;
  regressed: boolean;
  failed: boolean;
  failures: string[];
}

export function CaseTable({ rows, initialFailures = false }: { rows: CaseRow[]; initialFailures?: boolean }) {
  const [query, setQuery] = useState("");
  const [onlyFailures, setOnlyFailures] = useState(initialFailures);
  const normalized = query.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!onlyFailures || row.failed) &&
      (normalized === "" ||
        [row.id, row.strategy, row.prompt, ...row.failures].some((value) => value.toLowerCase().includes(normalized)))
  );

  return (
    <section className="panel">
      <div className="toolbar">
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search traces</span>
          <input type="search" placeholder="Search cases, prompts or scorers" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={onlyFailures} onChange={(e) => setOnlyFailures(e.target.checked)} />
          Failed checks only
        </label>
        <span className="muted toolbar-count" aria-live="polite">{visible.length} of {rows.length}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Case</th>
              <th>Result</th>
              <th className="num">Steps</th>
              <th className="num">Tokens</th>
              <th className="num">Cost</th>
              <th className="num">Latency</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td className="case-cell">
                  <Link className="row-link mono" href={row.href}>{row.id}</Link>
                  <div className="muted truncate">{row.prompt || row.strategy}</div>
                </td>
                <td>
                  <span className={`badge ${row.regressed ? "fail" : row.failed ? "warn" : "pass"}`}>
                    {row.regressed ? "Regression" : row.failed ? "Existing failure" : "Passed"}
                  </span>
                  {row.failures.length > 0 && <div className="failure-list mono">{row.failures.join(", ")}</div>}
                </td>
                <td className="num">{row.steps}</td>
                <td className="num">{row.tokens}</td>
                <td className="num">{row.cost}</td>
                <td className="num">{row.latency}</td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr><td colSpan={6} className="empty">No cases match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
