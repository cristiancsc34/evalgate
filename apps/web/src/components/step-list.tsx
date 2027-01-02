import { Bot, Flag, MessageSquareReply, Wrench } from "lucide-react";
import type { AgentTrace, Step } from "@evalgate/engine";

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "undefined";
}

function StepBody({ step }: { step: Step }) {
  switch (step.type) {
    case "llm_call":
      return (
        <>
          {step.outputText !== undefined && <p className="prewrap">{step.outputText}</p>}
          <dl className="kv">
            {step.finishReason !== undefined && (<><dt>Finish reason</dt><dd><code>{step.finishReason}</code></dd></>)}
            {step.usage !== undefined && (<><dt>Token usage</dt><dd>{step.usage.inputTokens ?? 0} input, {step.usage.outputTokens ?? 0} output</dd></>)}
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

function StepIcon({ type }: { type: Step["type"] }) {
  if (type === "llm_call") return <Bot size={17} aria-hidden="true" />;
  if (type === "tool_call") return <Wrench size={16} aria-hidden="true" />;
  if (type === "tool_result") return <MessageSquareReply size={16} aria-hidden="true" />;
  return <Flag size={16} aria-hidden="true" />;
}

/** Step-by-step view of a trace, usable for traces generated in the browser. */
export function StepList({ trace, label }: { trace: AgentTrace; label: string }) {
  return (
    <section className="panel timeline-panel generated-timeline" aria-label={label}>
      <div className="panel-heading">
        <h2>{label}</h2>
        <span className="muted">Expand a step for details</span>
      </div>
      <div className="step step-head" aria-hidden="true">
        <span>#</span><span>Step</span><span className="num">Tokens</span><span className="num">Latency</span>
      </div>
      {trace.steps.map((step) => {
        const isError = step.type === "tool_result" && step.error !== undefined;
        const tokens = step.type === "llm_call" && step.usage !== undefined
          ? (step.usage.inputTokens ?? 0) + (step.usage.outputTokens ?? 0)
          : undefined;
        return (
          <details className={`step-details ${isError ? "step-error" : ""}`} key={step.index}>
            <summary className="step">
              <span className="step-index">{step.index}</span>
              <span className="step-main">
                <span className={`step-icon icon-${step.type}`}><StepIcon type={step.type} /></span>
                <span className="step-text">
                  <span className="step-title">
                    <span className="step-type">{step.type}</span>
                    <span className="step-name">{step.type === "tool_call" || step.type === "tool_result" ? step.toolName : step.type === "llm_call" ? step.model ?? trace.model : "Final response"}</span>
                  </span>
                </span>
              </span>
              <span className="num generated-metric" data-label={tokens !== undefined ? "Tokens" : undefined}>{tokens ?? ""}</span>
              <span className="num generated-metric" data-label={step.latencyMs !== undefined ? "Latency" : undefined}>{step.latencyMs !== undefined ? `${step.latencyMs} ms` : ""}</span>
            </summary>
            <div className="step-content"><StepBody step={step} /></div>
          </details>
        );
      })}
    </section>
  );
}
