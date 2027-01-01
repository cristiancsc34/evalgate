export interface StepDiff {
  index: number;
  baseline: string | undefined;
  current: string | undefined;
}

export function diffSteps(baseline: readonly string[], current: readonly string[]): StepDiff[] {
  const diffs: StepDiff[] = [];
  const length = Math.max(baseline.length, current.length);
  for (let index = 0; index < length; index++) {
    if (baseline[index] !== current[index]) {
      diffs.push({ index, baseline: baseline[index], current: current[index] });
    }
  }
  return diffs;
}
