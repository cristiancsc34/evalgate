import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { COMMENT_MARKER, renderComment, renderErrorComment } from "./comment.js";
import { findCommit, findPullRequest, upsertStickyComment } from "./github.js";
import { InputError, parseInputs, splitSuitePatterns } from "./inputs.js";
import { main } from "./main.js";
import { runSuites } from "./report.js";
import { resolveSuites } from "./suites.js";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "evalgate-action-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("input parsing", () => {
  it("uses defaults", () => {
    expect(parseInputs({ EVALGATE_SUITE: "suites/support.json" })).toEqual({
      suitePatterns: ["suites/support.json"],
      baseline: "main",
      comment: true,
      failOnRegression: true,
      token: undefined
    });
  });

  it("splits lists on commas and newlines", () => {
    expect(splitSuitePatterns("a.json, b.json\n c.json\n\n")).toEqual(["a.json", "b.json", "c.json"]);
    expect(parseInputs({ EVALGATE_SUITE: "suites/a.json\nsuites/b.json", EVALGATE_BASELINE: " main " }).suitePatterns).toEqual([
      "suites/a.json",
      "suites/b.json"
    ]);
  });

  it("parses booleans", () => {
    const inputs = parseInputs({ EVALGATE_SUITE: "a.json", EVALGATE_COMMENT: "FALSE", EVALGATE_FAIL_ON_REGRESSION: "no", EVALGATE_TOKEN: "t" });
    expect(inputs.comment).toBe(false);
    expect(inputs.failOnRegression).toBe(false);
    expect(inputs.token).toBe("t");
    expect(parseInputs({ EVALGATE_SUITE: "a.json", EVALGATE_COMMENT: "" }).comment).toBe(true);
  });

  it("rejects a missing suite and invalid booleans", () => {
    expect(() => parseInputs({})).toThrow(InputError);
    expect(() => parseInputs({ EVALGATE_SUITE: " , " })).toThrow(InputError);
    expect(() => parseInputs({ EVALGATE_SUITE: "a.json", EVALGATE_COMMENT: "maybe" })).toThrow(/comment/);
    expect(() => parseInputs({ EVALGATE_SUITE: "a.json", EVALGATE_FAIL_ON_REGRESSION: "2" })).toThrow(/fail-on-regression/);
  });
});

describe("suite resolution", () => {
  it("resolves paths and globs, sorted and deduplicated", () => {
    const suites = resolveSuites(["suites/support.json", "suites/support-prompt-*.json", "./suites/support.json"], repoRoot);
    expect(suites).toEqual(["suites/support-prompt-change.json", "suites/support-prompt-control.json", "suites/support.json"]);
  });

  it("fails on a missing file or an empty glob", () => {
    expect(() => resolveSuites(["suites/missing.json"], repoRoot)).toThrow(/not found/);
    expect(() => resolveSuites(["suites/nothing-*.json"], repoRoot)).toThrow(/No suite files matched/);
  });
});

describe("gate results", () => {
  it("passes safe suites and reports regressions", () => {
    const ok = runSuites(["suites/support.json", "suites/support-prompt-control.json"], "main", repoRoot);
    expect(ok.exitCode).toBe(0);
    expect(ok.regressions).toBe(0);
    expect(ok.passRate).toBe(100);

    const bad = runSuites(["suites/support-prompt-control.json", "suites/support-prompt-change.json"], "main", repoRoot);
    expect(bad.exitCode).toBe(1);
    expect(bad.regressions).toBe(1);
    const change = bad.suites.find((s) => s.path === "suites/support-prompt-change.json");
    expect(change?.regressions.map((r) => r.scorer)).toEqual(["tool_order", "step_limit", "token_budget"]);
  });

  it("returns exit code 2 for an unknown baseline", () => {
    const result = runSuites(["suites/support.json"], "nope", repoRoot);
    expect(result.exitCode).toBe(2);
    expect(result.suites[0]?.error).toMatch(/no baseline named/);
  });
});

describe("comment rendering", () => {
  it("renders a passing table", () => {
    const body = renderComment(runSuites(["suites/support-prompt-control.json"], "main", repoRoot), { baseline: "main" });
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain("**Result: no regression (exit code 0).**");
    expect(body).toContain("| support-prompt-control | " + String.fromCharCode(96) + "suites/support-prompt-control.json" + String.fromCharCode(96) + " | " + String.fromCharCode(96) + "main" + String.fromCharCode(96) + " | 1 | 0 | 100% | pass |");
    expect(body).toContain("### Scorer regressions\n\nNone.");
  });

  it("renders the regression table with scorer details", () => {
    const body = renderComment(runSuites(["suites/support-prompt-change.json"], "main", repoRoot), {
      baseline: "main",
      commit: "0123456789abcdef",
      runUrl: "https://github.com/o/r/actions/runs/1"
    });
    expect(body).toContain("**Result: regression detected (exit code 1).** 1 of 1 cases regressed.");
    expect(body).toContain("| 1 | 1 | 0% | regression |");
    expect(body).toContain("| Suite | Case | Scorer | Details |");
    expect(body).toMatch(/\| support-prompt-change \| order-status-v1-vs-v2 \| .tool_order. \| expected/);
    expect(body).toContain("token_budget");
    expect(body).toContain("commit " + String.fromCharCode(96) + "0123456" + String.fromCharCode(96));
    expect(body).toContain("[workflow run](https://github.com/o/r/actions/runs/1)");
    expect(body).not.toContain("\u2014");
  });

  it("renders invalid input", () => {
    const body = renderComment(runSuites(["suites/support.json"], "nope", repoRoot), { baseline: "nope" });
    expect(body).toContain("invalid input (exit code 2)");
    expect(body).toContain("### Errors");
    expect(renderErrorComment("Missing input", { baseline: "main" })).toContain("Missing input");
  });
});

describe("pull request comments", () => {
  it("finds the pull request only for pull request events", () => {
    const dir = tempDir();
    const eventPath = join(dir, "event.json");
    writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 7 } }));
    expect(findPullRequest({ GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: "o/r" })).toEqual({
      owner: "o",
      repo: "r",
      number: 7
    });
    expect(findPullRequest({ GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: "o/r" })).toBeUndefined();
  });

  it("uses the pull request head commit for the comment and falls back to GITHUB_SHA", async () => {
    const dir = tempDir();
    const eventPath = join(dir, "event.json");
    const head = "aaaaaaabbbbbbbbccccccccddddddddeeeeeeee";
    const merged = "ffffffff11111111222222223333333344444444";
    writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 7, head: { sha: head } } }));
    const env = {
      GITHUB_WORKSPACE: repoRoot,
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_REPOSITORY: "o/r",
      GITHUB_SHA: merged,
      GITHUB_API_URL: "https://api.test",
      EVALGATE_SUITE: "suites/support-prompt-change.json",
      EVALGATE_TOKEN: "token"
    };
    expect(findCommit(env)).toBe(head);
    expect(findCommit({ ...env, GITHUB_EVENT_NAME: "push" })).toBe(merged);

    const bodies: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return new Response("[]", { status: 200 });
      }
      bodies.push((JSON.parse(String(init?.body)) as { body: string }).body);
      return new Response(JSON.stringify({ html_url: "https://example.test/c/1" }), { status: 201 });
    }) as typeof fetch;
    try {
      expect(await main(env)).toBe(1);
      expect(await main({ ...env, EVALGATE_SUITE: "suites/missing.json" })).toBe(2);
      writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 7 } }));
      expect(findCommit(env)).toBe(merged);
      expect(await main(env)).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
    const tick = String.fromCharCode(96);
    expect(bodies).toHaveLength(3);
    expect(bodies[0]).toContain("commit " + tick + "aaaaaaa" + tick);
    expect(bodies[0]).not.toContain("fffffff");
    expect(bodies[1]).toContain("commit " + tick + "aaaaaaa" + tick);
    expect(bodies[2]).toContain("commit " + tick + "fffffff" + tick);

    writeFileSync(eventPath, "not json");
    expect(findCommit(env)).toBe(merged);
    expect(findCommit({})).toBeUndefined();
  });

  it("updates the existing sticky comment instead of creating a new one", async () => {
    const calls: { url: string; method: string }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method });
      if (method === "GET") {
        return new Response(JSON.stringify([{ id: 1, body: "other" }, { id: 42, body: COMMENT_MARKER + "\nold" }]), { status: 200 });
      }
      return new Response(JSON.stringify({ html_url: "https://example.test/c/42" }), { status: 200 });
    }) as typeof fetch;
    const result = await upsertStickyComment({ owner: "o", repo: "r", number: 3 }, "token", "new", "https://api.test", fakeFetch);
    expect(result).toEqual({ action: "updated", url: "https://example.test/c/42" });
    expect(calls[1]).toEqual({ url: "https://api.test/repos/o/r/issues/comments/42", method: "PATCH" });
  });

  it("creates a comment when none exists", async () => {
    const calls: { url: string; method: string }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? "GET" });
      if ((init?.method ?? "GET") === "GET") {
        return new Response("[]", { status: 200 });
      }
      return new Response(JSON.stringify({ html_url: "https://example.test/c/1" }), { status: 201 });
    }) as typeof fetch;
    const result = await upsertStickyComment({ owner: "o", repo: "r", number: 3 }, "token", "new", "https://api.test", fakeFetch);
    expect(result.action).toBe("created");
    expect(calls[1]).toEqual({ url: "https://api.test/repos/o/r/issues/3/comments", method: "POST" });
  });
});

describe("action entry point", () => {
  function run(env: Record<string, string | undefined>) {
    const dir = tempDir();
    const output = join(dir, "output.txt");
    writeFileSync(output, "");
    return main({ GITHUB_WORKSPACE: repoRoot, GITHUB_OUTPUT: output, EVALGATE_COMMENT: "false", ...env }).then((code) => ({
      code,
      outputs: readFileSync(output, "utf8")
    }));
  }

  it("exits 0 and writes outputs for passing suites", async () => {
    const result = await run({ EVALGATE_SUITE: "suites/support.json\nsuites/support-prompt-control.json" });
    expect(result.code).toBe(0);
    expect(result.outputs).toBe("exit-code=0\nregressions=0\npass-rate=100\n");
  });

  it("exits 1 on regression unless fail-on-regression is false", async () => {
    const failing = await run({ EVALGATE_SUITE: "suites/support-prompt-change.json" });
    expect(failing.code).toBe(1);
    expect(failing.outputs).toBe("exit-code=1\nregressions=1\npass-rate=0\n");
    const soft = await run({ EVALGATE_SUITE: "suites/support-prompt-change.json", EVALGATE_FAIL_ON_REGRESSION: "false" });
    expect(soft.code).toBe(0);
    expect(soft.outputs).toContain("exit-code=1");
  });

  it("exits 2 on invalid input", async () => {
    expect((await run({ EVALGATE_SUITE: "suites/missing.json" })).code).toBe(2);
    expect((await run({ EVALGATE_SUITE: "suites/*.json", EVALGATE_BASELINE: "nope" })).code).toBe(2);
    expect((await run({})).code).toBe(2);
    const glob = await run({ EVALGATE_SUITE: "suites/support-prompt-*.json" });
    expect(glob.code).toBe(1);
  });
});
