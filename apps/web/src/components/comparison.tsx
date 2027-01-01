import Link from "next/link";
import { SCORERS, scorerRegressions, type SuitePair, type SuiteView } from "../lib/data";
import { formatNumber } from "../lib/format";
import { GateBadge, checkHref } from "./ui";

export function SuiteOutcome({ suite, label }: { suite: SuiteView; label: string }) {
  const percent = suite.cases.length === 0 ? 100 : ((suite.cases.length - suite.regressedCases) / suite.cases.length) * 100;
  return (
    <div className="outcome">
      <div className="outcome-head">
        <h3>{label}</h3>
        <GateBadge exitCode={suite.exitCode} />
        <Link className="mono muted-link" href={checkHref(suite)}>{suite.id}</Link>
      </div>
      <div className="outcome-number">
        <strong>{suite.regressedCases}</strong>
        <span>of {suite.cases.length} {suite.cases.length === 1 ? "case" : "cases"} regressed</span>
      </div>
      <div className="progress" role="img" aria-label={`${suite.cases.length - suite.regressedCases} of ${suite.cases.length} cases without regression`}>
        <span className="progress-pass" style={{ width: `${percent}%` }} />
        <span className="progress-fail" style={{ width: `${100 - percent}%` }} />
      </div>
      <div className="outcome-meta">
        <span>{suite.regressions} scorer {suite.regressions === 1 ? "regression" : "regressions"}</span>
        <span>{formatNumber(suite.metrics.tokens)} tokens</span>
        <code>exit {suite.exitCode}</code>
      </div>
    </div>
  );
}

export function Comparison({ pair, showAll = false }: { pair: SuitePair; showAll?: boolean }) {
  return (
    <section className="panel comparison" id={pair.id}>
      <div className="panel-heading">
        <h3>{pair.label}</h3>
      </div>
      <div className="outcomes">
        <SuiteOutcome suite={pair.reference} label={pair.referenceLabel} />
        <SuiteOutcome suite={pair.candidate} label={pair.candidateLabel} />
      </div>
      <div className="table-wrap">
        <table className="compact">
          <thead>
            <tr>
              <th>Regressions by scorer</th>
              <th className="num">{pair.referenceLabel}</th>
              <th className="num">{pair.candidateLabel}</th>
            </tr>
          </thead>
          <tbody>
            {SCORERS.filter(
              (scorer) =>
                showAll ||
                pair.reference.scorers.some((s) => s.scorer === scorer && s.evaluated > 0) ||
                pair.candidate.scorers.some((s) => s.scorer === scorer && s.evaluated > 0)
            ).map((scorer) => {
              const a = scorerRegressions(pair.reference, scorer);
              const b = scorerRegressions(pair.candidate, scorer);
              return (
                <tr key={scorer}>
                  <td><code>{scorer}</code></td>
                  <td className={`num ${a > 0 ? "count-fail" : "count-zero"}`}>{a}</td>
                  <td className={`num ${b > 0 ? "count-fail" : "count-zero"}`}>{b}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
