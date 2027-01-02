import { appendFileSync } from "node:fs";
import { renderComment, renderErrorComment, type CommentContext } from "./comment.js";
import { findCommit, findPullRequest, upsertStickyComment } from "./github.js";
import { InputError, parseInputs } from "./inputs.js";
import { runSuites, type GateSummary } from "./report.js";
import { resolveSuites } from "./suites.js";

type Env = Record<string, string | undefined>;

function setOutputs(env: Env, outputs: Record<string, string | number>): void {
  const file = env.GITHUB_OUTPUT;
  const text = Object.entries(outputs).map(([k, v]) => k + "=" + String(v)).join("\n") + "\n";
  if (file !== undefined && file !== "") {
    appendFileSync(file, text);
  }
}

function summaryText(summary: GateSummary): string {
  const lines = summary.suites.map((s) => s.path + ": exit " + s.exitCode + ", " + s.regressedCases + "/" + s.cases + " cases regressed" + (s.error !== undefined ? " (" + s.error + ")" : ""));
  lines.push("EvalGate exit code " + summary.exitCode + ", regressions " + summary.regressions + ", pass rate " + summary.passRate + "%");
  return lines.join("\n");
}

/** Entry point of the action. Returns the process exit code. */
export async function main(env: Env): Promise<number> {
  const workspace = env.GITHUB_WORKSPACE ?? process.cwd();
  const commit = findCommit(env);
  const context: CommentContext = {
    baseline: (env.EVALGATE_BASELINE ?? "").trim() || "main",
    ...(env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? { runUrl: env.GITHUB_SERVER_URL + "/" + env.GITHUB_REPOSITORY + "/actions/runs/" + env.GITHUB_RUN_ID }
      : {}),
    ...(commit !== undefined ? { commit } : {})
  };

  let commentEnabled = false;
  let token: string | undefined;
  const postComment = async (body: string): Promise<void> => {
    if (!commentEnabled) {
      return;
    }
    const target = findPullRequest(env);
    if (target === undefined) {
      console.log("EvalGate: not a pull request event, skipping the comment.");
      return;
    }
    if (token === undefined) {
      console.log("::warning::EvalGate: no GitHub token available, skipping the comment.");
      return;
    }
    try {
      const result = await upsertStickyComment(target, token, body, env.GITHUB_API_URL ?? "https://api.github.com");
      console.log("EvalGate: " + result.action + " comment " + result.url);
    } catch (error) {
      console.log("::warning::EvalGate: " + (error instanceof Error ? error.message : String(error)) + ". The token needs pull-requests: write.");
    }
  };

  try {
    const inputs = parseInputs(env);
    commentEnabled = inputs.comment;
    token = inputs.token;
    context.baseline = inputs.baseline;
    const paths = resolveSuites(inputs.suitePatterns, workspace);
    const summary = runSuites(paths, inputs.baseline, workspace);
    console.log(summaryText(summary));
    setOutputs(env, { "exit-code": summary.exitCode, regressions: summary.regressions, "pass-rate": summary.passRate });
    await postComment(renderComment(summary, context));
    if (summary.exitCode === 1 && !inputs.failOnRegression) {
      console.log("EvalGate: regression detected, but fail-on-regression is false, so the job continues.");
      return 0;
    }
    if (summary.exitCode === 1) {
      console.log("::error::EvalGate: regression detected.");
    }
    if (summary.exitCode === 2) {
      console.log("::error::EvalGate: invalid suite or baseline.");
    }
    return summary.exitCode;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!(error instanceof InputError)) {
      console.log("::error::EvalGate: " + message);
    } else {
      console.log("::error::EvalGate: " + message);
    }
    // Inputs that failed before parsing still respect an explicit comment: false.
    if (!commentEnabled) {
      commentEnabled = !["false", "0", "no"].includes((env.EVALGATE_COMMENT ?? "").trim().toLowerCase());
      token = (env.EVALGATE_TOKEN ?? "").trim() || undefined;
    }
    setOutputs(env, { "exit-code": 2, regressions: 0, "pass-rate": 0 });
    await postComment(renderErrorComment(message, context));
    return 2;
  }
}
