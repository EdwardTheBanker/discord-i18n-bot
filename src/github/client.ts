import { communityBranchName } from "../locales";
import type { CrateName, Env, LocaleCode } from "../types";
import { getGitHubInstallationToken } from "./auth";

const GITHUB_API_BASE = "https://api.github.com";

export interface ApplyDispatchPayload {
  suggestion_id: string;
  locale: LocaleCode;
  crate: CrateName;
  key: string;
  value: string;
  author: string;
  author_id: string;
  reviewer: string;
}

export interface OpenCommunityPr {
  number: number;
  title: string;
  htmlUrl: string;
  branch: string;
  draft: boolean;
  updatedAt: string;
}

export async function triggerApplyDispatch(env: Env, payload: ApplyDispatchPayload): Promise<void> {
  const token = await getGitHubInstallationToken(env);
  const resp = await fetch(`${GITHUB_API_BASE}/repos/${env.GITHUB_REPO}/dispatches`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "irori-discord-i18n-bot",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      event_type: "discord-i18n-apply",
      client_payload: payload,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`GitHub repository_dispatch failed (${resp.status}): ${text}`);
  }
}

interface RawGitHubPr {
  number: number;
  title: string;
  html_url: string;
  draft?: boolean;
  updated_at: string;
  head?: { ref?: string };
}

export async function listOpenCommunityPrs(
  env: Env,
  locale?: LocaleCode,
): Promise<OpenCommunityPr[]> {
  const token = await getGitHubInstallationToken(env);
  const owner = env.GITHUB_REPO.split("/")[0] ?? "";
  const url = locale
    ? `${GITHUB_API_BASE}/repos/${env.GITHUB_REPO}/pulls?state=open&head=${encodeURIComponent(`${owner}:${communityBranchName(locale)}`)}&per_page=10`
    : `${GITHUB_API_BASE}/repos/${env.GITHUB_REPO}/pulls?state=open&per_page=100`;

  const resp = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "irori-discord-i18n-bot",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`GitHub pulls query failed (${resp.status}): ${text}`);
  }
  const raw = (await resp.json()) as RawGitHubPr[];
  return raw
    .filter((pr) => typeof pr.head?.ref === "string" && pr.head.ref.startsWith("i18n/community-"))
    .map((pr) => ({
      number: pr.number,
      title: pr.title,
      htmlUrl: pr.html_url,
      branch: pr.head!.ref!,
      draft: Boolean(pr.draft),
      updatedAt: pr.updated_at,
    }));
}
