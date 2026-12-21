import type { CrateName, LocaleCode } from "./types";

export interface LocaleInfo {
  code: LocaleCode;
  nativeName: string;
  flag: string;
  slug: string;
  discordLocales: readonly string[];
}

/**
 * Mirrors `LANGUAGES` in `crates/ui/src/i18n.rs` (excluding English source).
 */
export const LOCALES: readonly LocaleInfo[] = [
  { code: "pt_BR", nativeName: "Português (Brasil)", flag: "🇧🇷", slug: "pt-br", discordLocales: ["pt-BR"] },
  { code: "pt", nativeName: "Português", flag: "🇵🇹", slug: "pt", discordLocales: ["pt-PT", "pt"] },
  { code: "es", nativeName: "Español", flag: "🇪🇸", slug: "es", discordLocales: ["es-ES", "es-419", "es"] },
  { code: "de", nativeName: "Deutsch", flag: "🇩🇪", slug: "de", discordLocales: ["de"] },
  { code: "fr", nativeName: "Français", flag: "🇫🇷", slug: "fr", discordLocales: ["fr"] },
  { code: "it", nativeName: "Italiano", flag: "🇮🇹", slug: "it", discordLocales: ["it"] },
  { code: "nl", nativeName: "Nederlands", flag: "🇳🇱", slug: "nl", discordLocales: ["nl"] },
  { code: "pl", nativeName: "Polski", flag: "🇵🇱", slug: "pl", discordLocales: ["pl"] },
  { code: "cs", nativeName: "Čeština", flag: "🇨🇿", slug: "cs", discordLocales: ["cs"] },
  { code: "ro", nativeName: "Română", flag: "🇷🇴", slug: "ro", discordLocales: ["ro"] },
  { code: "sv", nativeName: "Svenska", flag: "🇸🇪", slug: "sv", discordLocales: ["sv-SE", "sv"] },
  { code: "tr", nativeName: "Türkçe", flag: "🇹🇷", slug: "tr", discordLocales: ["tr"] },
  { code: "ru", nativeName: "Русский", flag: "🇷🇺", slug: "ru", discordLocales: ["ru"] },
  { code: "uk", nativeName: "Українська", flag: "🇺🇦", slug: "uk", discordLocales: ["uk"] },
  { code: "ja", nativeName: "日本語", flag: "🇯🇵", slug: "ja", discordLocales: ["ja"] },
  { code: "ko", nativeName: "한국어", flag: "🇰🇷", slug: "ko", discordLocales: ["ko"] },
  { code: "zh_Hans", nativeName: "简体中文", flag: "🇨🇳", slug: "zh-hans", discordLocales: ["zh-CN"] },
  { code: "zh_Hant", nativeName: "繁體中文", flag: "🇹🇼", slug: "zh-hant", discordLocales: ["zh-TW"] },
] as const;

const LOCALE_BY_CODE = new Map<string, LocaleInfo>(LOCALES.map((item) => [item.code, item]));
const LOCALE_BY_DISCORD = new Map<string, LocaleCode>();
for (const info of LOCALES) {
  for (const dl of info.discordLocales) {
    LOCALE_BY_DISCORD.set(dl.toLowerCase(), info.code);
  }
}

export const CRATE_AREA_LABELS: Record<CrateName, string> = {
  "feature-library": "Library",
  "feature-game": "Game Page",
  "feature-settings": "Settings",
  "feature-manage": "Manage",
  "feature-bigpicture": "Big Picture",
  irori: "App",
  ui: "UI",
};

export function isLocaleCode(value: string): value is LocaleCode {
  return LOCALE_BY_CODE.has(value);
}

export function getLocaleInfo(code: LocaleCode): LocaleInfo {
  const info = LOCALE_BY_CODE.get(code);
  if (!info) {
    throw new Error(`Unknown locale code: ${code}`);
  }
  return info;
}

export function formatLocaleLabel(code: LocaleCode): string {
  const info = getLocaleInfo(code);
  return `${info.flag} ${info.nativeName}`;
}

export function detectLocaleFromDiscord(discordLocale: string | undefined): LocaleCode | null {
  if (!discordLocale) {
    return null;
  }
  const normalized = discordLocale.trim().toLowerCase();
  const exact = LOCALE_BY_DISCORD.get(normalized);
  if (exact) {
    return exact;
  }
  const prefix = normalized.split("-")[0];
  if (prefix && prefix !== "en") {
    return LOCALE_BY_DISCORD.get(prefix) ?? null;
  }
  return null;
}

export function communityBranchName(code: LocaleCode): string {
  return `i18n/community-${getLocaleInfo(code).slug}`;
}
