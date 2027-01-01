import type { Metadata } from "next";
import Link from "next/link";
import { FileJson } from "lucide-react";
import { GateBadge, KindBadge, PageHeader, suiteHref } from "../../components/ui";
import { getSuites } from "../../lib/data";
import { formatCost, formatDuration, formatNumber } from "../../lib/format";

export const metadata: Metadata = { title: "Traces" };

export default function TracesPage() {
  const suites = getSuites();
  const count = suites.reduce((n, s) => n + s.cases.length, 0);
  return (
    <>
      <PageHeader title="Trace suites" description={`${suites.length} committed suites, ${count} current traces. Each case also includes its main baseline.`} />
      <section className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Suite</th>
              <th>Variant</th>
              <th>Result</th>
              <th className="num">Traces</th>
              <th className="num">Tokens</th>
              <th className="num">Cost</th>
              <th className="num">Total latency</th>
            </tr>
          </thead>
          <tbody>
            {suites.map((suite) => (
              <tr key={suite.id}>
                <td>
                  <Link className="row-link with-icon" href={suiteHref(suite)}>
                    <FileJson size={17} aria-hidden="true" />
                    <span className="mono">{suite.id}.json</span>
                  </Link>
                  <div className="muted file-agent">{suite.agent}</div>
                </td>
                <td><KindBadge kind={suite.kind} /></td>
                <td><GateBadge exitCode={suite.exitCode} /></td>
                <td className="num">{suite.cases.length}</td>
                <td className="num">{formatNumber(suite.metrics.tokens)}</td>
                <td className={`num ${suite.metrics.costUsd === undefined ? "muted" : ""}`}>{formatCost(suite.metrics.costUsd)}</td>
                <td className="num">{formatDuration(suite.metrics.latencyMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="note">Most mock traces do not record cost. EvalGate shows only values stored in the trace.</p>
    </>
  );
}
