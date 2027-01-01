import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, CircleCheck, CircleX, Route } from "lucide-react";
import { Breadcrumbs, CaseBadge, GateBadge, KindBadge, PageHeader, suiteHref } from "../../../components/ui";
import { getSuite, getSuites } from "../../../lib/data";
import { humanize, traceHref } from "../../../lib/format";

type Props = { params: Promise<{ suite: string }> };
export const dynamicParams = false;

export function generateStaticParams() {
  return getSuites().map((suite) => ({ suite: suite.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Check ${(await params).suite}` };
}

function Result({ passed }: { passed: boolean }) {
  return passed ? (
    <span className="result text-pass"><CircleCheck size={15} aria-hidden="true" /> Pass</span>
  ) : (
    <span className="result text-fail"><CircleX size={15} aria-hidden="true" /> Fail</span>
  );
}

export default async function CheckPage({ params }: Props) {
  const suite = getSuite((await params).suite);
  if (suite === undefined) notFound();
  const cases = [...suite.cases].sort((a, b) => Number(b.comparison.regressed) - Number(a.comparison.regressed));
  return (
    <>
      <Breadcrumbs items={[{ label: "Checks", href: "/checks/" }, { label: suite.id }]} />
      <PageHeader title={suite.name} description={<><KindBadge kind={suite.kind} /><GateBadge exitCode={suite.exitCode} /><code>exit {suite.exitCode}</code></>}>
        <Link className="button" href={suiteHref(suite)}><Route size={16} aria-hidden="true" /> Browse traces</Link>
      </PageHeader>

      <pre className="terminal"><code>evalgate check --suite {suite.file} --baseline main</code></pre>

      <section className="panel">
        <div className="panel-heading">
          <h2>Results by scorer</h2>
          <span className="muted">{suite.regressedCases} of {suite.cases.length} cases regressed</span>
        </div>
        <div className="table-wrap">
          <table className="compact">
            <thead>
              <tr><th>Scorer</th><th className="num">Evaluated</th><th className="num">Failed now</th><th className="num">New regressions</th></tr>
            </thead>
            <tbody>
              {suite.scorers.filter((s) => s.evaluated > 0).map((s) => (
                <tr key={s.scorer}>
                  <td><code>{s.scorer}</code></td>
                  <td className="num">{s.evaluated}</td>
                  <td className="num">{s.failures}</td>
                  <td className={`num ${s.regressions > 0 ? "count-fail" : "count-zero"}`}>{s.regressions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="section-heading"><h2>Cases</h2></div>
      <section className="panel">
        {cases.map((item, i) => (
          <details className="check-case" key={item.id} open={cases.length === 1 || (i === 0 && item.comparison.regressed)}>
            <summary>
              <span className="check-case-name">
                <span className="mono">{item.id}</span>
                {item.strategy !== undefined && <span className="muted">{humanize(item.strategy)}</span>}
              </span>
              <span className="check-case-status">
                {item.regressedScorers.length > 0 && <span className="muted mono failure-inline">{item.regressedScorers.join(", ")}</span>}
                <CaseBadge item={item} />
                <ChevronDown className="chevron" size={16} aria-hidden="true" />
              </span>
            </summary>
            <div className="table-wrap">
              <table className="compact">
                <thead><tr><th>Scorer</th><th>Baseline</th><th>Current</th><th>Details</th></tr></thead>
                <tbody>
                  {item.comparison.scorers.map((s) => (
                    <tr key={s.scorer} className={s.regressed ? "regressed-row" : ""}>
                      <td><code>{s.scorer}</code></td>
                      <td><Result passed={s.baselinePassed} /></td>
                      <td><Result passed={s.currentPassed} /></td>
                      <td className="details-cell">
                        {s.regressed && <strong className="text-fail">Regression. </strong>}
                        {!s.regressed && !s.currentPassed && <strong>Baseline also failed. </strong>}
                        {s.details.join("; ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="check-links">
              <Link className="inline-link" href={traceHref(suite.id, item.id) + "/"}>Current trace</Link>
              <Link className="inline-link" href={traceHref(suite.id, item.id, true) + "/"}>Baseline trace</Link>
              <span className="muted">
                Replay: {item.comparison.replay.steps} events, {item.comparison.replay.cacheHits} cache hits,{" "}
                {item.comparison.replay.deterministic ? "deterministic" : "nondeterministic"}
              </span>
            </div>
          </details>
        ))}
      </section>
    </>
  );
}
