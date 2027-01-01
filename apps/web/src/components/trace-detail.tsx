import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bot, ChevronDown, CircleCheck, CircleX, Flag, ListChecks, MessageSquareReply, Repeat, Wrench } from "lucide-react";
import type { Step } from "@evalgate/engine";
import { getCase, metadataText } from "../lib/data";
import { formatCost, formatDuration, formatNumber, humanize, traceHref } from "../lib/format";
import { Breadcrumbs, CaseBadge, GateBadge, KindBadge, PageHeader, checkHref, suiteHref } from "./ui";

function stepTitle(step: Step, model: string): string {
  switch (step.type) {
    case "llm_call":
      return step.model ?? model;
    case "tool_call":
    case "tool_result":
      return step.toolName;
    case "final":
      return "Final response";
  }
}

function stepIcon(step: Step) {
  switch (step.type) {
    case "llm_call":
      return <Bot size={17} aria-hidden="true" />;
    case "tool_call":
      return <Wrench size={16} aria-hidden="true" />;
    case "tool_result":
      return <MessageSquareReply size={16} aria-hidden="true" />;
    case "final":
      return <Flag size={16} aria-hidden="true" />;
  }
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "undefined";
}

function StepContent({ step }: { step: Step }) {
  switch (step.type) {
    case "llm_call":
      return (
        <>
          {step.outputText !== undefined && <p className="prewrap">{step.outputText}</p>}
          <dl className="kv">
            {step.finishReason !== undefined && <><dt>Finish reason</dt><dd><code>{step.finishReason}</code></dd></>}
            {step.usage !== undefined && (
              <>
                <dt>Token usage</dt>
                <dd>{formatNumber(step.usage.inputTokens)} input, {formatNumber(step.usage.outputTokens)} output</dd>
              </>
            )}
          </dl>
        </>
      );
    case "tool_call":
      return (
        <>
          <div className="content-label">Arguments <span className="mono">{step.toolCallId}</span></div>
          <pre className="code-block">{json(step.args)}</pre>
        </>
      );
    case "tool_result":
      return (
        <>
          <div className={`content-label ${step.error !== undefined ? "text-fail" : ""}`}>
            {step.error !== undefined ? "Error" : "Result"} <span className="mono">{step.toolCallId}</span>
          </div>
          <pre className={`code-block ${step.error !== undefined ? "error" : ""}`}>
            {step.error ?? (step.result === undefined ? "No result recorded" : json(step.result))}
          </pre>
        </>
      );
    case "final":
      return <p className="prewrap">{step.outputText}</p>;
  }
}

function preview(step: Step): string {
  switch (step.type) {
    case "llm_call":
      return step.outputText ?? (step.finishReason === "tool-calls" ? "Model requested a tool call" : "");
    case "tool_call":
      return JSON.stringify(step.args);
    case "tool_result":
      return step.error ?? (step.result === undefined ? "" : JSON.stringify(step.result));
    case "final":
      return step.outputText;
  }
}

function cell(value: number | undefined, format: (v: number | undefined) => string) {
  return value === undefined ? <span className="muted" title="Not recorded">n/a</span> : format(value);
}

export function TraceDetail({ suiteId, caseId, isBaseline }: { suiteId: string; caseId: string; isBaseline: boolean }) {
  const found = getCase(suiteId, caseId);
  if (found === undefined) notFound();
  const { suite, item } = found;
  const trace = isBaseline ? item.baseline : item.trace;
  const metrics = isBaseline ? item.baselineMetrics : item.metrics;
  const index = suite.cases.findIndex((c) => c.id === item.id);
  const previous = suite.cases[index - 1];
  const next = suite.cases[index + 1];
  const forbidden = Array.isArray(item.expectations.forbiddenTools) ? (item.expectations.forbiddenTools as unknown[]) : [];
  const systemPrompt = metadataText(trace, "systemPrompt");
  const promptVersion = metadataText(trace, "promptVersion");
  const maxLatency = Math.max(1, ...trace.steps.map((s) => s.latencyMs ?? 0));

  return (
    <>
      <Breadcrumbs
        items={[
          { label: "Traces", href: "/traces/" },
          { label: suite.id, href: suiteHref(suite) },
          { label: isBaseline ? `${item.id} (baseline)` : item.id }
        ]}
      />
      <PageHeader title={item.id} description={<><span className="mono">{trace.agent}</span><span>{trace.model}</span><KindBadge kind={suite.kind} /></>}>
        <div className="segmented" aria-label="Trace version">
          <Link href={traceHref(suite.id, item.id) + "/"} aria-current={!isBaseline ? "page" : undefined} className={!isBaseline ? "selected" : ""}>Current</Link>
          <Link href={traceHref(suite.id, item.id, true) + "/"} aria-current={isBaseline ? "page" : undefined} className={isBaseline ? "selected" : ""}>Baseline main</Link>
        </div>
      </PageHeader>

      <div className="stats">
        <div><span>Steps</span><strong>{trace.steps.length}</strong></div>
        <div>
          <span>Tokens</span>
          <strong>{formatNumber(metrics.tokens)}</strong>
          {metrics.tokens !== undefined && <small>{formatNumber(metrics.inputTokens)} input / {formatNumber(metrics.outputTokens)} output</small>}
        </div>
        <div><span>Cost</span><strong className={metrics.costUsd === undefined ? "unrecorded" : ""}>{formatCost(metrics.costUsd)}</strong></div>
        <div><span>Latency</span><strong className={metrics.latencyMs === undefined ? "unrecorded" : ""}>{formatDuration(metrics.latencyMs)}</strong></div>
      </div>

      {item.prompt !== undefined && (
        <div className="prompt-box">
          <div className="content-label">{item.strategy !== undefined ? `Case input: ${humanize(item.strategy)}` : "Case input"}</div>
          <p className="prewrap">{item.prompt}</p>
        </div>
      )}

      <div className="detail-grid">
        <section className="panel timeline-panel" aria-labelledby="steps-title">
          <div className="panel-heading">
            <h2 id="steps-title">{isBaseline ? "Baseline steps" : "Current steps"}</h2>
            <span className="muted">Expand a step for details</span>
          </div>
          <div className="step step-head" aria-hidden="true">
            <span>#</span><span>Step</span><span className="num">Tokens</span><span className="num">Cost</span><span className="num">Latency</span>
          </div>
          {trace.steps.length === 0 && <p className="empty">This trace has no steps.</p>}
          {trace.steps.map((step) => {
            const isError = step.type === "tool_result" && step.error !== undefined;
            const isForbidden = step.type === "tool_call" && forbidden.includes(step.toolName);
            const tokens = step.type === "llm_call" && step.usage !== undefined && (step.usage.inputTokens !== undefined || step.usage.outputTokens !== undefined)
              ? (step.usage.inputTokens ?? 0) + (step.usage.outputTokens ?? 0)
              : undefined;
            const cost = step.type === "llm_call" ? step.costUsd : undefined;
            return (
              <details className={`step-details ${isError || isForbidden ? "step-alert" : ""}`} key={step.index} open={isError || isForbidden}>
                <summary className="step">
                  <span className="step-index mono">{step.index + 1}</span>
                  <span className="step-main">
                    <span className={`step-icon icon-${step.type}`}>{stepIcon(step)}</span>
                    <span className="step-text">
                      <span className="step-title">
                        <code className="step-type">{step.type}</code>
                        <span className="step-name">{stepTitle(step, trace.model)}</span>
                        {isForbidden && <span className="badge fail">Forbidden</span>}
                        {isError && <span className="badge fail">Error</span>}
                      </span>
                      <span className="step-preview">{preview(step)}</span>
                    </span>
                    <ChevronDown className="chevron" size={15} aria-hidden="true" />
                  </span>
                  <span className="num step-metric" data-label="Tokens">{cell(tokens, formatNumber)}</span>
                  <span className="num step-metric" data-label="Cost">{cell(cost, formatCost)}</span>
                  <span className="num step-metric latency" data-label="Latency">
                    {cell(step.latencyMs, formatDuration)}
                    {step.latencyMs !== undefined && <span className="latency-bar"><span style={{ width: `${(step.latencyMs / maxLatency) * 100}%` }} /></span>}
                  </span>
                </summary>
                <div className="step-content"><StepContent step={step} /></div>
              </details>
            );
          })}
          <p className="panel-note">n/a means the value was not recorded for that step.</p>
        </section>

        <aside className="side-stack">
          <section className="panel">
            <div className="panel-heading">
              <h2>{isBaseline ? "Baseline checks" : "Current checks"}</h2>
              {!isBaseline && <CaseBadge item={item} />}
            </div>
            <ul className="score-list">
              {item.comparison.scorers.map((s) => {
                const passed = isBaseline ? s.baselinePassed : s.currentPassed;
                return (
                  <li key={s.scorer}>
                    <div className="score-line">
                      {passed ? <CircleCheck className="text-pass" size={16} aria-label="Passed" /> : <CircleX className="text-fail" size={16} aria-label="Failed" />}
                      <code>{s.scorer}</code>
                      {!isBaseline && s.regressed && <span className="regression-label">Regressed</span>}
                    </div>
                    {!isBaseline && s.details.length > 0 && (
                      <ul className="score-details">{s.details.map((d, i) => <li key={i}>{d}</li>)}</ul>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="panel-bottom">
              <Link href={checkHref(suite)} className="inline-link"><ListChecks size={15} aria-hidden="true" /> Suite check results</Link>
            </div>
          </section>

          <section className="panel padded">
            <h2 className="with-icon"><Repeat size={16} aria-hidden="true" /> Replay</h2>
            <dl className="kv stacked">
              <dt>Trace ID</dt><dd className="mono">{trace.id}</dd>
              <dt>Current trace replay</dt>
              <dd>{item.comparison.replay.steps} events, {item.comparison.replay.cacheHits} cache hits</dd>
              <dt>Determinism</dt>
              <dd>{item.comparison.replay.deterministic ? "Two replays produced the same trajectory" : "Replays differed"}</dd>
              <dt>Suite gate</dt><dd><GateBadge exitCode={suite.exitCode} /></dd>
            </dl>
          </section>

          {systemPrompt !== undefined && (
            <section className="panel padded">
              <h2>System prompt {promptVersion !== undefined && <span className="tag">{promptVersion}</span>}</h2>
              <p className="prewrap sidebar-text">{systemPrompt}</p>
            </section>
          )}

          <section className="panel">
            <details className="plain-details">
              <summary>Metadata and expectations</summary>
              <div className="plain-content">
                <div className="content-label">Metadata</div>
                <pre className="code-block">{json(trace.metadata ?? {})}</pre>
                <div className="content-label">Expectations</div>
                <pre className="code-block">{json(item.expectations)}</pre>
              </div>
            </details>
          </section>
        </aside>
      </div>

      <nav className="pager" aria-label="Adjacent traces">
        {previous !== undefined ? <Link className="button" href={traceHref(suite.id, previous.id, isBaseline) + "/"}><ArrowLeftIcon /> {previous.id}</Link> : <span />}
        {next !== undefined ? <Link className="button" href={traceHref(suite.id, next.id, isBaseline) + "/"}>{next.id} <ArrowRightIcon /></Link> : <span />}
      </nav>
    </>
  );
}

function ArrowLeftIcon() {
  return <ArrowLeft size={15} aria-hidden="true" />;
}
function ArrowRightIcon() {
  return <ArrowRight size={15} aria-hidden="true" />;
}
