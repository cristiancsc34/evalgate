import { readFileSync } from "node:fs";
import { COMMENT_MARKER } from "./comment.js";

export interface PullRequestTarget {
  owner: string;
  repo: string;
  number: number;
}

type Env = Record<string, string | undefined>;

/** Returns the pull request that triggered the workflow, or undefined when the event is not a pull request. */
export function findPullRequest(env: Env): PullRequestTarget | undefined {
  const eventName = env.GITHUB_EVENT_NAME ?? "";
  if (eventName !== "pull_request" && eventName !== "pull_request_target") {
    return undefined;
  }
  const eventPath = env.GITHUB_EVENT_PATH;
  const repository = env.GITHUB_REPOSITORY ?? "";
  if (eventPath === undefined || !repository.includes("/")) {
    return undefined;
  }
  const payload = JSON.parse(readFileSync(eventPath, "utf8")) as { pull_request?: { number?: number }; number?: number };
  const number = payload.pull_request?.number ?? payload.number;
  if (typeof number !== "number") {
    return undefined;
  }
  const [owner, repo] = repository.split("/") as [string, string];
  return { owner, repo, number };
}

interface IssueComment {
  id: number;
  body?: string;
  user?: { type?: string };
}

export interface CommentResult {
  action: "created" | "updated";
  url: string;
}

/** Creates the EvalGate comment on the pull request, or updates the existing one identified by the marker. */
export async function upsertStickyComment(
  target: PullRequestTarget,
  token: string,
  body: string,
  apiUrl = "https://api.github.com",
  fetchImpl: typeof fetch = fetch
): Promise<CommentResult> {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: "Bearer " + token,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json"
  };
  const base = apiUrl + "/repos/" + target.owner + "/" + target.repo;
  let existing: IssueComment | undefined;
  for (let page = 1; page <= 20 && existing === undefined; page++) {
    const response = await fetchImpl(base + "/issues/" + target.number + "/comments?per_page=100&page=" + page, { headers });
    if (!response.ok) {
      throw new Error("Could not list pull request comments: HTTP " + response.status);
    }
    const comments = (await response.json()) as IssueComment[];
    existing = comments.find((c) => typeof c.body === "string" && c.body.includes(COMMENT_MARKER));
    if (comments.length < 100) {
      break;
    }
  }
  const response = existing === undefined
    ? await fetchImpl(base + "/issues/" + target.number + "/comments", { method: "POST", headers, body: JSON.stringify({ body }) })
    : await fetchImpl(base + "/issues/comments/" + existing.id, { method: "PATCH", headers, body: JSON.stringify({ body }) });
  if (!response.ok) {
    throw new Error("Could not " + (existing === undefined ? "create" : "update") + " the pull request comment: HTTP " + response.status);
  }
  const saved = (await response.json()) as { html_url?: string };
  return { action: existing === undefined ? "created" : "updated", url: saved.html_url ?? "" };
}
