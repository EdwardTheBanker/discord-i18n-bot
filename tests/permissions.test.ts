import { describe, expect, it } from "vitest";
import { canReviewLocale, isServerAdmin } from "../src/review/permissions";
import { resolveTargetChannelId } from "../src/review/routing";
import type { Env } from "../src/types";

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    I18N_KV: {} as KVNamespace,
    DISCORD_PUBLIC_KEY: "",
    DISCORD_APP_ID: "app",
    DISCORD_BOT_TOKEN: "tok",
    GITHUB_APP_ID: "1",
    GITHUB_APP_PRIVATE_KEY: "",
    GITHUB_INSTALLATION_ID: "1",
    CALLBACK_SECRET: "secret",
    GITHUB_REPO: "irori-app/irori",
    DISCORD_DEFAULT_CHANNEL_ID: "chan-default",
    REVIEWER_ROLE_IDS: "role-global-1, role-global-2",
    LOCALE_REVIEWER_ROLE_MAP: JSON.stringify({ ja: ["role-ja"], pt_BR: "role-ptbr" }),
    LOCALE_CHANNEL_MAP: JSON.stringify({ ja: "chan-ja" }),
    ...overrides,
  };
}

describe("permissions and routing", () => {
  it("grants access to server admins, global reviewers, and matching locale reviewers", () => {
    const env = makeEnv();
    expect(isServerAdmin({ roles: [], permissions: "8" })).toBe(true);
    expect(isServerAdmin({ roles: [], permissions: "32" })).toBe(true);
    expect(canReviewLocale(env, { roles: [], permissions: "8" }, "de")).toBe(true);
    expect(canReviewLocale(env, { roles: ["role-global-2"], permissions: "0" }, "de")).toBe(true);
    expect(canReviewLocale(env, { roles: ["role-ja"], permissions: "0" }, "ja")).toBe(true);
    expect(canReviewLocale(env, { roles: ["role-ptbr"], permissions: "0" }, "pt_BR")).toBe(true);
  });

  it("denies locale reviewer on other languages and denies regular members", () => {
    const env = makeEnv();
    expect(canReviewLocale(env, { roles: ["role-ja"], permissions: "0" }, "pt_BR")).toBe(false);
    expect(canReviewLocale(env, { roles: ["role-regular"], permissions: "0" }, "pt_BR")).toBe(false);
    expect(canReviewLocale(env, undefined, "pt_BR")).toBe(false);
  });

  it("resolves per-locale channel override or falls back to default", () => {
    const env = makeEnv();
    expect(resolveTargetChannelId(env, "ja")).toBe("chan-ja");
    expect(resolveTargetChannelId(env, "pt_BR")).toBe("chan-default");
  });
});
