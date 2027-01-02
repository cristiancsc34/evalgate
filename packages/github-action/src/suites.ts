import { existsSync, globSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { InputError } from "./inputs.js";

const GLOB_CHARS = /[*?[\]{}]/;

function isGlob(pattern: string): boolean {
  return GLOB_CHARS.test(pattern);
}

/**
 * Resolves suite paths and globs against the workspace.
 * Returns paths relative to the workspace, sorted and without duplicates.
 * Throws InputError when a path is missing or a pattern matches nothing.
 */
export function resolveSuites(patterns: readonly string[], workspace: string): string[] {
  const found = new Set<string>();
  for (const pattern of patterns) {
    if (isGlob(pattern)) {
      const matches = globSync(pattern, { cwd: workspace })
        .map((match) => (isAbsolute(match) ? relative(workspace, match) : match))
        .filter((match) => statSync(resolve(workspace, match)).isFile())
        .sort();
      if (matches.length === 0) {
        throw new InputError(`No suite files matched "${pattern}"`);
      }
      for (const match of matches) {
        found.add(match);
      }
      continue;
    }
    const absolute = resolve(workspace, pattern);
    if (!existsSync(absolute) || !statSync(absolute).isFile()) {
      throw new InputError(`Suite file not found: ${pattern}`);
    }
    found.add(isAbsolute(pattern) ? relative(workspace, absolute) || pattern : pattern.replace(/^\.\//, ""));
  }
  return [...found].sort();
}
