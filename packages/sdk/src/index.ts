export type CapturedCall<T> = {
  name: string;
  startedAt: number;
  durationMs: number;
} & (
  | { status: "ok"; output: T }
  | { status: "error"; error: string }
);

export async function captureCall<T>(
  name: string,
  run: () => Promise<T>,
  record: (call: CapturedCall<T>) => void,
  now: () => number = Date.now
): Promise<T> {
  const startedAt = now();
  let output: T;
  try {
    output = await run();
  } catch (error) {
    record({
      name,
      startedAt,
      durationMs: now() - startedAt,
      status: "error",
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
  record({ name, startedAt, durationMs: now() - startedAt, status: "ok", output });
  return output;
}

export { withEvalGate, finalizeTrace } from "./with-eval-gate.js";
export type { EvalGateOptions, EvalGateRecorder } from "./with-eval-gate.js";
