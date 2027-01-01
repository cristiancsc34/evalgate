export function formatDuration(durationMs: number | undefined): string {
  if (durationMs === undefined) return "Not recorded";
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  return `${(durationMs / 1000).toFixed(2)} s`;
}

export function formatCost(costUsd: number | undefined): string {
  if (costUsd === undefined) return "Not recorded";
  if (costUsd === 0) return "$0";
  const fixed = costUsd.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  const decimals = fixed.split(".")[1]?.length ?? 0;
  if (decimals < 2) return `$${costUsd.toFixed(2)}`;
  return `$${fixed}`;
}

export function formatNumber(value: number | undefined): string {
  if (value === undefined) return "Not recorded";
  return new Intl.NumberFormat("en-US").format(value);
}

export function humanize(value: string): string {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function traceHref(suite: string, caseId: string, baseline = false): string {
  const base = baseline ? "/baseline" : "/traces";
  return `${base}/${encodeURIComponent(suite)}/${encodeURIComponent(caseId)}`;
}
