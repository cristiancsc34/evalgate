import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Comparison } from "../../components/comparison";
import { GateBadge, KindBadge, PageHeader, checkHref } from "../../components/ui";
import { getSuites, metadataText, promptPair, safetyPairs } from "../../lib/data";
import { traceHref } from "../../lib/format";

export const metadata: Metadata = { title: "Checks" };

export default function ChecksPage() {
  const suites = getSuites();
  const pairs = safetyPairs(suites);
  const prompt = promptPair(suites);
  return (
    <>
      <PageHeader
        title="Regression checks"
        description="Each suite is replayed and scored against its main baseline. A regression is a scorer that passed on the baseline and fails now."
      />
      <nav className="jump-links" aria-label="Check sections">
        <a className="button" href="#safety">Safe vs vulnerable</a>
        <a className="button" href="#prompts">Prompt change vs control</a>
        <a className="button" href="#all-suites">All suites</a>
      </nav>

      <div className="section-heading" id="safety">
        <h2>Safe vs vulnerable agents</h2>
        <p>Both variants run the same adversarial scenarios.</p>
      </div>
      <div className="comparison-grid">
        {pairs.map((pair) => <Comparison key={pair.id} pair={pair} />)}
      </div>

      {prompt !== undefined && (
        <>
          <div className="section-heading" id="prompts">
            <h2>Prompt change vs control</h2>
            <p>The control repeats the v1 prompt. The changed prompt uses v2.</p>
          </div>
          <div className="prompt-grid">
            {[prompt.reference, prompt.candidate].map((suite) => {
              const item = suite.cases[0];
              if (item === undefined) return null;
              const before = metadataText(item.baseline, "systemPrompt");
              const after = metadataText(item.trace, "systemPrompt");
              return (
                <section className="panel padded" key={suite.id}>
                  <div className="spread">
                    <h3>
                      {suite.id === prompt.reference.id ? prompt.referenceLabel : prompt.candidateLabel}
                      <span className="tag">{metadataText(item.baseline, "promptVersion")} to {metadataText(item.trace, "promptVersion")}</span>
                    </h3>
                    <GateBadge exitCode={suite.exitCode} />
                  </div>
                  <blockquote>{after}</blockquote>
                  {before !== after && (
                    <details className="baseline-prompt">
                      <summary>Show baseline prompt</summary>
                      <p>{before}</p>
                    </details>
                  )}
                  <Link className="inline-link" href={traceHref(suite.id, item.id) + "/"}>Open trace <ArrowRight size={15} aria-hidden="true" /></Link>
                </section>
              );
            })}
          </div>
          <div className="prompt-comparison"><Comparison pair={prompt} /></div>
        </>
      )}

      <div className="section-heading" id="all-suites">
        <h2>All suites</h2>
      </div>
      <section className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Suite</th>
              <th>Variant</th>
              <th>Result</th>
              <th className="num">Regressed cases</th>
              <th className="num">Scorer regressions</th>
              <th className="num">Exit code</th>
            </tr>
          </thead>
          <tbody>
            {suites.map((suite) => (
              <tr key={suite.id}>
                <td><Link className="row-link mono" href={checkHref(suite)}>{suite.name}</Link></td>
                <td><KindBadge kind={suite.kind} /></td>
                <td><GateBadge exitCode={suite.exitCode} /></td>
                <td className="num">{suite.regressedCases} / {suite.cases.length}</td>
                <td className="num">{suite.regressions}</td>
                <td className="num mono">{suite.exitCode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
