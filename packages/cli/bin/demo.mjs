import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

register("../ts-extension-loader.mjs", import.meta.url);
const { buildPromptDemoSuite } = await import("../../engine/src/prompt-demo.ts");
const { runCli } = await import("../src/check.ts");

const root = fileURLToPath(new URL("../../../", import.meta.url));
const suites = [
  { path: "suites/support-prompt-control.json", version: "v1", expected: 0 },
  { path: "suites/support-prompt-change.json", version: "v2", expected: 1 }
];

if (process.argv.includes("--write")) {
  for (const suite of suites) {
    const target = resolve(root, suite.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(buildPromptDemoSuite(suite.version), null, 2) + "\n");
    console.log(`Wrote ${suite.path}`);
  }
}

console.log("EvalGate prompt change demo (deterministic mock agent, no API key)");
let ok = true;
for (const suite of suites) {
  console.log(`\n> evalgate check --suite ${suite.path} --baseline main`);
  const result = runCli(["check", "--suite", resolve(root, suite.path), "--baseline", "main"]);
  console.log(result.output);
  console.log(`Exit code: ${result.exitCode} (expected ${suite.expected})`);
  if (result.exitCode !== suite.expected) ok = false;
}
console.log(
  ok
    ? "\nDemo passed: the control run passed the gate and the prompt change regression was detected."
    : "\nDemo failed: at least one gate result differed from the expected result."
);
process.exitCode = ok ? 0 : 1;
