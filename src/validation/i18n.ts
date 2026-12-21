const PLACEHOLDER_RE = /\{([a-z_]+)\}/g;
const ANY_BRACE_TOKEN_RE = /\{([^{}\s]+)\}/g;
const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const MAX_VALUE_FLOOR = 4000;
const MAX_VALUE_RATIO = 6;

export interface ValidationOk {
  ok: true;
  normalized: string;
}

export type ValidationFailureReason =
  | "empty"
  | "unchanged"
  | "control_chars"
  | "too_long"
  | "placeholder_mismatch";

export interface ValidationError {
  ok: false;
  reason: ValidationFailureReason;
  maxLength?: number;
  missingPlaceholders?: string[];
  extraPlaceholders?: string[];
  likelyTranslatedPlaceholder?: boolean;
}

export type ValidationResult = ValidationOk | ValidationError;

export interface PlaceholderAutoFix {
  fixedValue: string;
  fromToken: string;
  toToken: string;
}

export function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_RE)) {
    const name = match[1];
    if (name) {
      found.add(name);
    }
  }
  return Array.from(found).sort();
}

export function validateSuggestion(
  rawValue: string,
  enValue: string,
  currentValue: string,
): ValidationResult {
  let normalized = rawValue.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (enValue === enValue.trim()) {
    normalized = normalized.trim();
  }
  if (!normalized.trim()) {
    return { ok: false, reason: "empty" };
  }
  if (CONTROL_CHAR_RE.test(normalized)) {
    return { ok: false, reason: "control_chars" };
  }
  const maxLength = Math.max(MAX_VALUE_FLOOR, enValue.length * MAX_VALUE_RATIO);
  if (normalized.length > maxLength) {
    return { ok: false, reason: "too_long", maxLength };
  }
  if (normalized === currentValue) {
    return { ok: false, reason: "unchanged" };
  }

  const expected = new Set(extractPlaceholders(enValue));
  const actual = new Set(extractPlaceholders(normalized));

  const missing: string[] = [];
  for (const token of expected) {
    if (!actual.has(token)) {
      missing.push(token);
    }
  }
  const extra: string[] = [];
  for (const token of actual) {
    if (!expected.has(token)) {
      extra.push(token);
    }
  }

  if (missing.length > 0 || extra.length > 0) {
    const braceTokens = new Set<string>();
    for (const m of normalized.matchAll(ANY_BRACE_TOKEN_RE)) {
      if (m[1]) {
        braceTokens.add(m[1]);
      }
    }
    const likelyTranslated =
      missing.length > 0 &&
      (extra.length > 0 || Array.from(braceTokens).some((t) => !expected.has(t)));

    return {
      ok: false,
      reason: "placeholder_mismatch",
      missingPlaceholders: missing.sort(),
      extraPlaceholders: extra.sort(),
      likelyTranslatedPlaceholder: likelyTranslated,
    };
  }

  return { ok: true, normalized };
}

/**
 * When a contributor translated a single `{placeholder}` name (e.g. `{name}` -> `{nome}`
 * or `{título}`), compute an unambiguous 1-click auto-fix candidate and re-validate it.
 */
export function computeSinglePlaceholderAutoFix(
  rawValue: string,
  enValue: string,
  currentValue: string,
): PlaceholderAutoFix | null {
  const expected = new Set(extractPlaceholders(enValue));
  const actual = new Set(extractPlaceholders(rawValue));

  const missing = Array.from(expected).filter((t) => !actual.has(t));
  if (missing.length !== 1) {
    return null;
  }

  const unknownBraced = new Set<string>();
  for (const match of rawValue.matchAll(ANY_BRACE_TOKEN_RE)) {
    const token = match[1];
    if (token && !expected.has(token)) {
      unknownBraced.add(token);
    }
  }
  if (unknownBraced.size !== 1) {
    return null;
  }

  const fromToken = Array.from(unknownBraced)[0]!;
  const toToken = missing[0]!;
  const candidate = rawValue.replaceAll(`{${fromToken}}`, `{${toToken}}`);
  const recheck = validateSuggestion(candidate, enValue, currentValue);
  if (!recheck.ok) {
    return null;
  }

  return {
    fixedValue: recheck.normalized,
    fromToken,
    toToken,
  };
}
