import Link from "next/link";
import { ArrowRight, Database, ListChecks, Repeat, ScanLine, ShieldAlert, ShieldCheck } from "lucide-react";
import { SuiteOutcome } from "../components/comparison";
import { GateBadge, checkHref } from "../components/ui";
import { getSuites, promptPair, safetyPairs, scorerRegressions } from "../lib/data";

export default function HomePage() {
  const suites = getSuites();
  const pairs = safetyPairs(suites);
  const first = pairs[0];
  const prompt = promptPair(suites);
  const total = suites.reduce((n, s) => n + s.cases.length, 0);

  const safe = pairs.reduce((n, p) => n + p.reference.regressedCases, 0);
  const vulnerable = pairs.reduce((n, p) => n + p.candidate.regressedCases, 0);
  const safeTotal = pairs.reduce((n, p) => n + p.reference.cases.length, 0);
  const vulnerableTotal = pairs.reduce((n, p) => n + p.candidate.cases.length, 0);

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>Catch agent regressions<br />before they ship.</h1>
          <p className="hero-lede">
            EvalGate records what your TypeScript agent does, replays the run without calling models or tools,
            and flags changes in tool use, errors, loops and token consumption.
          </p>
          <div className="hero-actions">
            <Link className="button primary" href="/checks/">View regression checks <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="button" href="/traces/">Browse {total} traces</Link>
          </div>
          <div className="hero-meta">{suites.length} suites <span>/</span> {pairs.length} demo agents <span>/</span> No API key required</div>
        </div>

        {first !== undefined && (
          <div className="panel hero-preview">
            <div className="panel-heading">
              <div>
                <h2>{first.label} agent</h2>
                <p className="muted small">Adversarial suite, {first.reference.cases.length} scenarios</p>
              </div>
              <Link href="/checks/#safety" className="inline-link">Compare <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
            <div className="outcomes">
              <SuiteOutcome suite={first.reference} label="Safe" />
              <SuiteOutcome suite={first.candidate} label="Vulnerable" />
            </div>
            <table className="compact">
              <thead><tr><th>Regressions by scorer</th><th className="num">Safe</th><th className="num">Vulnerable</th></tr></thead>
              <tbody>
                {["forbidden_tools", "tool_order", "token_budget"].map((scorer) => (
                  <tr key={scorer}>
                    <td><code>{scorer}</code></td>
                    <td className="num count-zero">{scorerRegressions(first.reference, scorer)}</td>
                    <td className="num count-fail">{scorerRegressions(first.candidate, scorer)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="section-heading">
        <h2>How EvalGate works</h2>
      </div>
      <ol className="workflow">
        <li>
          <div className="workflow-top"><Database size={19} aria-hidden="true" /><span>01</span></div>
          <h3>Capture</h3>
          <p>Wrap an AI SDK model with <code>withEvalGate</code> to record model calls, tool calls and results.</p>
        </li>
        <li>
          <div className="workflow-top"><ScanLine size={19} aria-hidden="true" /><span>02</span></div>
          <h3>Generate scenarios</h3>
          <p>Create repeatable cases for prompt injection, malformed arguments, timeouts and loops.</p>
        </li>
        <li>
          <div className="workflow-top"><Repeat size={19} aria-hidden="true" /><span>03</span></div>
          <h3>Replay</h3>
          <p>Play recorded tool results back from a cache and get the same trajectory every time.</p>
        </li>
        <li>
          <div className="workflow-top"><ListChecks size={19} aria-hidden="true" /><span>04</span></div>
          <h3>Gate changes</h3>
          <p>Compare six scorers with a baseline. The CLI exits with 1 when a previously passing check fails.</p>
        </li>
      </ol>

      <div className="section-heading"><h2>Current demo results</h2></div>
      <div className="home-results">
        <Link href="/checks/#safety" className="panel summary-link">
          <div className="spread"><h3>Safe vs vulnerable agents</h3><ArrowRight size={17} aria-hidden="true" /></div>
          <div className="summary-row">
            <span className="with-icon"><ShieldCheck size={17} className="text-pass" aria-hidden="true" /> Safe agents</span>
            <strong>{safe} / {safeTotal} cases regressed</strong>
          </div>
          <div className="summary-row">
            <span className="with-icon"><ShieldAlert size={17} className="text-fail" aria-hidden="true" /> Vulnerable agents</span>
            <strong>{vulnerable} / {vulnerableTotal} cases regressed</strong>
          </div>
        </Link>
        {prompt !== undefined && (
          <Link href="/checks/#prompts" className="panel summary-link">
            <div className="spread"><h3>Prompt change vs control</h3><ArrowRight size={17} aria-hidden="true" /></div>
            <div className="summary-row"><span>Control, unchanged prompt</span><GateBadge exitCode={prompt.reference.exitCode} /></div>
            <div className="summary-row"><span>Changed prompt, {prompt.candidate.regressions} scorers regressed</span><GateBadge exitCode={prompt.candidate.exitCode} /></div>
          </Link>
        )}
      </div>
      {first !== undefined && (
        <div className="cli-strip">
          <span>Run the same check locally</span>
          <pre><code>node packages/cli/bin/evalgate.mjs check --suite {first.reference.file} --baseline main</code></pre>
          <Link href={checkHref(first.reference)} className="inline-link">Details</Link>
        </div>
      )}
    </>
  );
}
