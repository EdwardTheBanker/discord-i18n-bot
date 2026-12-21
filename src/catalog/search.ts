import { CRATE_AREA_LABELS } from "../locales";
import type { CatalogEntry, DiscordSelectOption } from "../types";

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const PLACEHOLDER_STRIP_RE = /\{[a-z_]+\}/g;
const NON_WORD_RE = /[^\p{L}\p{N}]+/gu;
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export interface SearchMatch {
  entry: CatalogEntry;
  score: number;
}

export function normalizeForSearch(text: string): string {
  return text
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[\u2013\u2014]/g, "-")
    .normalize("NFD")
    .replace(COMBINING_MARKS_RE, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeForSearch(text: string): string[] {
  const cleaned = normalizeForSearch(text.replace(PLACEHOLDER_STRIP_RE, " "));
  if (!cleaned) {
    return [];
  }
  const tokens = cleaned
    .split(NON_WORD_RE)
    .filter((tok) => tok.length >= 2 || (tok.length === 1 && CJK_RE.test(tok)));
  return Array.from(new Set(tokens));
}

/**
 * Fast O(n) check for Damerau-Levenshtein distance <= 1 (single substitution,
 * insertion, deletion, or adjacent transposition) on tokens of length >= 4.
 */
export function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const la = a.length;
  const lb = b.length;
  if (la < 4 || lb < 4 || Math.abs(la - lb) > 1) {
    return false;
  }

  let i = 0;
  let j = 0;
  let edits = 0;

  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) {
      return false;
    }
    if (la === lb) {
      // Adjacent transposition (e.g. "baukcp" / "desinstlaar")
      if (i + 1 < la && a[i] === b[j + 1] && a[i + 1] === b[j]) {
        i += 2;
        j += 2;
      } else {
        i += 1;
        j += 1;
      }
    } else if (la > lb) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return true;
}

function tokenOverlapScore(queryTokens: readonly string[], targetText: string): number {
  if (queryTokens.length === 0) {
    return 0;
  }
  const targetTokens = tokenizeForSearch(targetText);
  if (targetTokens.length === 0) {
    return 0;
  }
  const targetSet = new Set(targetTokens);

  // Single-word typo fallback (e.g. "bckup" -> "backup", "desintalar" -> "desinstalar")
  if (queryTokens.length === 1) {
    const only = queryTokens[0]!;
    if (only.length < 4) {
      return 0;
    }
    for (const targetTok of targetTokens) {
      if (editDistanceAtMostOne(only, targetTok)) {
        return targetTokens.length === 1 ? 340 : 240;
      }
    }
    return 0;
  }

  let matched = 0;
  for (const tok of queryTokens) {
    if (targetSet.has(tok)) {
      matched += 1;
    } else if (tok.length >= 4 && targetTokens.some((t) => t.startsWith(tok))) {
      matched += 0.7;
    } else if (tok.length >= 4 && targetTokens.some((t) => editDistanceAtMostOne(tok, t))) {
      matched += 0.65;
    }
  }
  if (matched < 1.5) {
    return 0;
  }
  // Reward high coverage of the template's fixed words (helps when the user typed a game title
  // in place of `{name}` or `{title}`).
  const templateCoverage = matched / targetTokens.length;
  const queryCoverage = matched / queryTokens.length;
  if (templateCoverage < 0.45 && queryCoverage < 0.5) {
    return 0;
  }
  return Math.round(200 + templateCoverage * 120 + queryCoverage * 60);
}

export function searchCatalog(
  entries: readonly CatalogEntry[],
  rawQuery: string,
  limit = 25,
): SearchMatch[] {
  const q = normalizeForSearch(rawQuery);
  if (!q) {
    return entries.slice(0, limit).map((entry) => ({ entry, score: 1 }));
  }

  const queryTokens = tokenizeForSearch(rawQuery);
  const results: SearchMatch[] = [];

  for (const entry of entries) {
    const valNorm = normalizeForSearch(entry.v);
    const enNorm = normalizeForSearch(entry.e);
    const keyNorm = entry.k.toLowerCase();

    let score = 0;

    if (valNorm === q) {
      score = 1000;
    } else if (valNorm.startsWith(q)) {
      score = 820 - Math.min(120, valNorm.length - q.length);
    } else if (valNorm.includes(q)) {
      score = 650 - Math.min(120, valNorm.indexOf(q));
    } else if (enNorm === q) {
      score = 580;
    } else if (enNorm.startsWith(q)) {
      score = 520;
    } else if (enNorm.includes(q)) {
      score = 460;
    } else {
      const valTokScore = tokenOverlapScore(queryTokens, entry.v);
      const enTokScore = tokenOverlapScore(queryTokens, entry.e);
      if (valTokScore > 0 || enTokScore > 0) {
        score = Math.max(valTokScore, Math.round(enTokScore * 0.85));
      } else if (keyNorm.includes(q)) {
        score = 180;
      } else if (entry.ctx && normalizeForSearch(entry.ctx).includes(q)) {
        score = 140;
      }
    }

    if (score > 0) {
      results.push({ entry, score });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.entry.v.length - b.entry.v.length;
  });

  return results.slice(0, limit);
}

function truncate(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return clean.slice(0, Math.max(1, maxLen - 1)).trimEnd() + "…";
}

export function formatEntryArea(entry: CatalogEntry): string {
  const area = CRATE_AREA_LABELS[entry.c] ?? entry.c;
  if (entry.dup && entry.ctx) {
    return `${area} › ${entry.ctx}`;
  }
  return area;
}

export function formatAutocompleteChoice(entry: CatalogEntry): { name: string; value: string } {
  const prefix = `[${formatEntryArea(entry)}] `;
  const budget = Math.max(20, 100 - prefix.length);
  const name = truncate(`${prefix}${truncate(entry.v, budget)}`, 100);
  return { name, value: entry.id };
}

export function formatSelectOption(entry: CatalogEntry): DiscordSelectOption {
  const area = formatEntryArea(entry);
  const label = truncate(entry.v, 100);
  const description = truncate(`${area} • EN: ${entry.e}`, 100);
  return {
    label: label || entry.k,
    value: entry.id,
    description,
  };
}
