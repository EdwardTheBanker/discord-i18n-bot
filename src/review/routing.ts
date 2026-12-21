import type { Env, LocaleCode } from "../types";

function parseChannelMap(raw: string | undefined): Record<string, string> {
  if (!raw || !raw.trim()) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function resolveTargetChannelId(env: Env, locale: LocaleCode): string | null {
  const map = parseChannelMap(env.LOCALE_CHANNEL_MAP);
  const mapped = map[locale];
  if (mapped) {
    return mapped;
  }
  const fallback = env.DISCORD_DEFAULT_CHANNEL_ID?.trim();
  return fallback || null;
}
