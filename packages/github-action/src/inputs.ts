export interface ActionInputs {
  suitePatterns: string[];
  baseline: string;
  comment: boolean;
  failOnRegression: boolean;
  token: string | undefined;
}

export class InputError extends Error {}

function parseBoolean(name: string, value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (["true", "1", "yes"].includes(normalized)) {
    return true;
  }
  if (["false", "0", "no"].includes(normalized)) {
    return false;
  }
  throw new InputError(`Invalid value for ${name}: "${value}". Use true or false.`);
}

/** Splits the suite input on newlines and commas. Each entry is a path or a glob. */
export function splitSuitePatterns(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Reads action inputs from the environment set by action.yml. Throws InputError on invalid values. */
export function parseInputs(env: Record<string, string | undefined>): ActionInputs {
  const suitePatterns = splitSuitePatterns(env.EVALGATE_SUITE ?? "");
  if (suitePatterns.length === 0) {
    throw new InputError('Missing input "suite": provide a suite path, a list of paths, or a glob.');
  }
  const baseline = (env.EVALGATE_BASELINE ?? "").trim() || "main";
  const token = (env.EVALGATE_TOKEN ?? "").trim() || undefined;
  return {
    suitePatterns,
    baseline,
    comment: parseBoolean("comment", env.EVALGATE_COMMENT, true),
    failOnRegression: parseBoolean("fail-on-regression", env.EVALGATE_FAIL_ON_REGRESSION, true),
    token
  };
}
