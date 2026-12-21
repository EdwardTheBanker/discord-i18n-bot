import type { DiscordMember, Env, LocaleCode } from "../types";

const PERM_ADMINISTRATOR = 1n << 3n;
const PERM_MANAGE_GUILD = 1n << 5n;

function parseCsvIds(raw: string | undefined): Set<string> {
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
  );
}

function parseLocaleRoleMap(raw: string | undefined): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  if (!raw || !raw.trim()) {
    return result;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return result;
    }
    for (const [locale, value] of Object.entries(parsed as Record<string, unknown>)) {
      const roles = new Set<string>();
      if (typeof value === "string") {
        for (const id of parseCsvIds(value)) {
          roles.add(id);
        }
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === "string" && item.trim()) {
            roles.add(item.trim());
          }
        }
      }
      if (roles.size > 0) {
        result.set(locale, roles);
      }
    }
  } catch {
    return result;
  }
  return result;
}

export function isServerAdmin(member: DiscordMember | undefined): boolean {
  if (!member?.permissions) {
    return false;
  }
  try {
    const bits = BigInt(member.permissions);
    return (bits & PERM_ADMINISTRATOR) !== 0n || (bits & PERM_MANAGE_GUILD) !== 0n;
  } catch {
    return false;
  }
}

export function canReviewLocale(
  env: Env,
  member: DiscordMember | undefined,
  locale: LocaleCode,
): boolean {
  if (!member) {
    return false;
  }
  if (isServerAdmin(member)) {
    return true;
  }
  const memberRoles = new Set(member.roles ?? []);
  if (memberRoles.size === 0) {
    return false;
  }

  const globalReviewers = parseCsvIds(env.REVIEWER_ROLE_IDS);
  for (const roleId of globalReviewers) {
    if (memberRoles.has(roleId)) {
      return true;
    }
  }

  const perLocale = parseLocaleRoleMap(env.LOCALE_REVIEWER_ROLE_MAP);
  const localeRoles = perLocale.get(locale);
  if (localeRoles) {
    for (const roleId of localeRoles) {
      if (memberRoles.has(roleId)) {
        return true;
      }
    }
  }

  return false;
}
