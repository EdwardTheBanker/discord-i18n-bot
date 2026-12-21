import {
  formatAutocompleteChoice,
  formatSelectOption,
  searchCatalog,
} from "../catalog/search";
import {
  checkAndSetCooldown,
  getCatalog,
  getDraft,
  getPendingIds,
  getSuggestion,
  getUserLocale,
  putDraft,
  putSuggestion,
  setUserLocale,
  trackPendingSuggestion,
} from "../catalog/store";
import {
  detectLocaleFromDiscord,
  formatLocaleLabel,
  isLocaleCode,
  LOCALES,
} from "../locales";
import { listOpenCommunityPrs, triggerApplyDispatch } from "../github/client";
import { canReviewLocale, isServerAdmin } from "../review/permissions";
import { resolveTargetChannelId } from "../review/routing";
import type {
  DiscordInteraction,
  DiscordInteractionResponse,
  DiscordModalComponent,
  DiscordOption,
  Env,
  LocaleCode,
  SuggestionRecord,
} from "../types";
import { formatCopy, getUiCopy, type UiCopy } from "../ui-copy";
import { validateSuggestion } from "../validation/i18n";
import {
  editChannelMessage,
  editOriginalInteractionResponse,
  pinChannelMessage,
  postChannelMessage,
} from "./api";
import {
  buildLanguagePicker,
  buildPreviewMessage,
  buildSuggestionCard,
  buildWelcomePanel,
} from "./embeds";

const INTERACTION_PONG = 1;
const INTERACTION_COMMAND = 2;
const INTERACTION_COMPONENT = 3;
const INTERACTION_AUTOCOMPLETE = 4;
const INTERACTION_MODAL_SUBMIT = 5;

const RESPONSE_PONG = 1;
const RESPONSE_CHANNEL_MESSAGE = 4;
const RESPONSE_DEFERRED_CHANNEL_MESSAGE = 5;
const RESPONSE_UPDATE_MESSAGE = 7;
const RESPONSE_AUTOCOMPLETE = 8;
const RESPONSE_MODAL = 9;

const FLAG_EPHEMERAL = 64;

function ephemeralText(content: string): DiscordInteractionResponse {
  return {
    type: RESPONSE_CHANNEL_MESSAGE,
    data: {
      content,
      flags: FLAG_EPHEMERAL,
      allowed_mentions: { parse: [] },
    },
  };
}

function getActor(interaction: DiscordInteraction): { id: string; name: string } {
  const user = interaction.member?.user ?? interaction.user;
  const id = user?.id ?? "0";
  const name = user?.username ?? user?.global_name ?? "discord-user";
  return { id, name };
}

function getOptionString(options: readonly DiscordOption[] | undefined, name: string): string | null {
  if (!options) {
    return null;
  }
  const found = options.find((opt) => opt.name === name);
  return typeof found?.value === "string" ? found.value : null;
}

function extractModalValues(components: readonly DiscordModalComponent[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!components) {
    return out;
  }
  for (const row of components) {
    if (row.custom_id && typeof row.value === "string") {
      out[row.custom_id] = row.value;
    }
    if (row.components) {
      for (const child of row.components) {
        if (child.custom_id && typeof child.value === "string") {
          out[child.custom_id] = child.value;
        }
      }
    }
  }
  return out;
}

function shortId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function resolveUserLocale(
  env: Env,
  interaction: DiscordInteraction,
  explicit?: string | null,
): Promise<LocaleCode | null> {
  if (explicit && isLocaleCode(explicit)) {
    return explicit;
  }
  const actor = getActor(interaction);
  const saved = await getUserLocale(env, actor.id);
  if (saved && isLocaleCode(saved)) {
    return saved;
  }
  return detectLocaleFromDiscord(interaction.locale);
}

function buildSearchModal(copy: UiCopy, locale: LocaleCode): DiscordInteractionResponse {
  const langLabel = formatLocaleLabel(locale);
  return {
    type: RESPONSE_MODAL,
    data: {
      custom_id: `modal:search:${locale}`,
      title: formatCopy(copy.searchModalTitle, { lang: langLabel }).slice(0, 45),
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "query",
              style: 1,
              label: copy.searchInputLabel.slice(0, 45),
              placeholder: copy.searchInputPlaceholder.slice(0, 100),
              required: true,
              min_length: 1,
              max_length: 120,
            },
          ],
        },
      ],
    },
  };
}

function buildSuggestModal(
  copy: UiCopy,
  locale: LocaleCode,
  entryId: string,
  prefillValue: string,
  prefillReason = "",
): DiscordInteractionResponse {
  const langLabel = formatLocaleLabel(locale);
  return {
    type: RESPONSE_MODAL,
    data: {
      custom_id: `modal:suggest:${locale}:${entryId}`,
      title: formatCopy(copy.suggestModalTitle, { lang: langLabel }).slice(0, 45),
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "value",
              style: 2,
              label: copy.suggestInputLabel.slice(0, 45),
              required: true,
              min_length: 1,
              max_length: 4000,
              value: prefillValue.slice(0, 4000),
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "reason",
              style: 1,
              label: copy.reasonInputLabel.slice(0, 45),
              placeholder: copy.reasonInputPlaceholder.slice(0, 100),
              required: false,
              max_length: 250,
              value: prefillReason.slice(0, 250),
            },
          ],
        },
      ],
    },
  };
}

function formatValidationError(
  copy: UiCopy,
  err: Extract<ReturnType<typeof validateSuggestion>, { ok: false }>,
): string {
  switch (err.reason) {
    case "empty":
      return `❌ ${copy.errEmpty}`;
    case "unchanged":
      return `ℹ️ ${copy.errUnchanged}`;
    case "control_chars":
      return `❌ ${copy.errControlChars}`;
    case "too_long":
      return `❌ ${formatCopy(copy.errTooLong, { max: err.maxLength ?? 4000 })}`;
    case "placeholder_mismatch": {
      const parts: string[] = [];
      if (err.missingPlaceholders && err.missingPlaceholders.length > 0) {
        parts.push(
          formatCopy(copy.errPlaceholderMissing, {
            tokens: err.missingPlaceholders.map((t) => `\`{${t}}\``).join(", "),
          }),
        );
      }
      if (err.extraPlaceholders && err.extraPlaceholders.length > 0) {
        parts.push(
          formatCopy(copy.errPlaceholderExtra, {
            tokens: err.extraPlaceholders.map((t) => `\`{${t}}\``).join(", "),
          }),
        );
      }
      parts.push(copy.errPlaceholderTranslatedHint);
      return `⚠️ ${parts.join("\n")}`;
    }
  }
}

async function handleAutocomplete(
  env: Env,
  interaction: DiscordInteraction,
): Promise<DiscordInteractionResponse> {
  const options = interaction.data?.options;
  const explicitLang = getOptionString(options, "language");
  const query = getOptionString(options, "text") ?? "";
  const locale = await resolveUserLocale(env, interaction, explicitLang);
  if (!locale) {
    return {
      type: RESPONSE_AUTOCOMPLETE,
      data: { choices: [] },
    };
  }
  const catalog = await getCatalog(env, locale);
  if (!catalog) {
    return {
      type: RESPONSE_AUTOCOMPLETE,
      data: { choices: [] },
    };
  }
  const matches = searchCatalog(catalog.bundle.entries, query, 25);
  return {
    type: RESPONSE_AUTOCOMPLETE,
    data: {
      choices: matches.map((m) => formatAutocompleteChoice(m.entry)),
    },
  };
}

async function handleTranslateCommand(
  env: Env,
  interaction: DiscordInteraction,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const options = interaction.data?.options;
  const explicitLang = getOptionString(options, "language");
  const textParam = (getOptionString(options, "text") ?? "").trim();

  const locale = await resolveUserLocale(env, interaction, explicitLang);
  if (!locale) {
    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: buildLanguagePicker(copy, "search", null),
    };
  }
  if (explicitLang && isLocaleCode(explicitLang)) {
    const actor = getActor(interaction);
    await setUserLocale(env, actor.id, explicitLang);
  }

  const catalog = await getCatalog(env, locale);
  if (!catalog) {
    return ephemeralText(
      `⚠️ ${formatCopy(copy.errCatalogNotSynced, { lang: formatLocaleLabel(locale) })}`,
    );
  }

  // Exact selection from autocomplete returns the 12-hex entry ID.
  const directEntry = catalog.byId.get(textParam);
  if (directEntry) {
    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: buildPreviewMessage(copy, locale, directEntry),
    };
  }

  // Fallback when user hit Enter without picking an autocomplete option.
  const matches = searchCatalog(catalog.bundle.entries, textParam, 25);
  if (matches.length === 0) {
    return ephemeralText(
      formatCopy(copy.searchNoResults, { query: textParam || "…", lang: formatLocaleLabel(locale) }),
    );
  }
  if (matches.length === 1 && matches[0]) {
    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: buildPreviewMessage(copy, locale, matches[0].entry),
    };
  }
  return {
    type: RESPONSE_CHANNEL_MESSAGE,
    data: {
      content: formatCopy(copy.searchSelectHeader, {
        lang: formatLocaleLabel(locale),
        query: textParam,
      }),
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: `search:pick:${locale}`,
              placeholder: copy.searchSelectPlaceholder.slice(0, 100),
              options: matches.map((m) => formatSelectOption(m.entry)),
            },
          ],
        },
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: `🔍 ${copy.btnSearchAgain}`, custom_id: `search:again:${locale}` },
            { type: 2, style: 2, label: `🌐 ${copy.btnChangeLang}`, custom_id: "panel:lang" },
          ],
        },
      ],
      flags: FLAG_EPHEMERAL,
      allowed_mentions: { parse: [] },
    },
  };
}

async function handleTranslateStatusCommand(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const explicitLang = getOptionString(interaction.data?.options, "language");
  const filterLocale = explicitLang && isLocaleCode(explicitLang) ? explicitLang : undefined;

  ctx.waitUntil(
    (async () => {
      try {
        const prs = await listOpenCommunityPrs(env, filterLocale);
        const targetLocales = filterLocale ? [filterLocale] : LOCALES.map((l) => l.code);
        const pendingEntries: Array<{ locale: LocaleCode; count: number }> = [];
        for (const loc of targetLocales) {
          const ids = await getPendingIds(env, loc);
          if (ids.length > 0) {
            pendingEntries.push({ locale: loc, count: ids.length });
          }
        }

        const prLines =
          prs.length > 0
            ? prs.map((pr) => `• **${pr.branch}** — [#${pr.number}](${pr.htmlUrl})${pr.draft ? " *(Draft)*" : ""}`)
            : [copy.statusNoPr];

        const fields = [{ name: "GitHub Draft PRs", value: prLines.join("\n").slice(0, 1024) }];

        if (pendingEntries.length > 0) {
          fields.push({
            name: "Pending in Discord",
            value: pendingEntries
              .map((p) => `• ${formatLocaleLabel(p.locale)}: **${p.count}**`)
              .join("\n")
              .slice(0, 1024),
          });
        }

        if (filterLocale) {
          const cat = await getCatalog(env, filterLocale);
          fields.push({
            name: "Catalog sync",
            value: cat
              ? `${cat.bundle.count} strings • \`${cat.bundle.sha.slice(0, 7) || "unknown"}\` (${cat.bundle.generated_at})`
              : "Not synced yet",
          });
        }

        await editOriginalInteractionResponse(env.DISCORD_APP_ID, interaction.token, {
          embeds: [
            {
              title: `📊 ${copy.statusTitle}`,
              color: 0xff6b2c,
              fields,
            },
          ],
          flags: FLAG_EPHEMERAL,
        });
      } catch (err) {
        await editOriginalInteractionResponse(env.DISCORD_APP_ID, interaction.token, {
          content: `⚠️ Failed to query status: ${err instanceof Error ? err.message : String(err)}`,
          flags: FLAG_EPHEMERAL,
        });
      }
    })(),
  );

  return {
    type: RESPONSE_DEFERRED_CHANNEL_MESSAGE,
    data: { flags: FLAG_EPHEMERAL },
  };
}

async function handleTranslateSetupCommand(
  env: Env,
  interaction: DiscordInteraction,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  if (!isServerAdmin(interaction.member)) {
    return ephemeralText("❌ Only server administrators can post the translation panel.");
  }
  const channelId = interaction.channel_id;
  if (!channelId) {
    return ephemeralText("❌ Could not detect current channel.");
  }
  const posted = await postChannelMessage(env, channelId, buildWelcomePanel(getUiCopy("en")));
  const pinned = await pinChannelMessage(env, channelId, posted.id);
  return ephemeralText(
    pinned
      ? `✅ Translation panel posted and pinned in <#${channelId}>.`
      : `✅ Translation panel posted in <#${channelId}>. Pin it manually (or grant Manage Messages) so newcomers always see it!`,
  );
}

async function triggerApplyInBackground(
  env: Env,
  record: SuggestionRecord,
  reviewerId: string,
  reviewerName: string,
): Promise<void> {
  try {
    await triggerApplyDispatch(env, {
      suggestion_id: record.id,
      locale: record.locale,
      crate: record.crate,
      key: record.key,
      value: record.suggested,
      author: record.authorName,
      author_id: record.authorId,
      reviewer: reviewerName,
    });
  } catch (err) {
    const failed: SuggestionRecord = {
      ...record,
      status: "failed",
      reviewerId,
      reviewerName,
      error: err instanceof Error ? err.message : "Failed to dispatch GitHub Actions workflow.",
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, failed);
    await editChannelMessage(
      env,
      failed.channelId,
      failed.messageId,
      buildSuggestionCard(failed, getUiCopy("en")),
    );
  }
}

async function handleComponent(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const customId = interaction.data?.custom_id ?? "";
  const actor = getActor(interaction);

  if (customId === "panel:suggest") {
    const locale = await resolveUserLocale(env, interaction);
    if (!locale) {
      return {
        type: RESPONSE_CHANNEL_MESSAGE,
        data: buildLanguagePicker(copy, "search", null),
      };
    }
    return buildSearchModal(copy, locale);
  }

  if (customId === "panel:lang") {
    const current = await resolveUserLocale(env, interaction);
    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: buildLanguagePicker(copy, "save", current),
    };
  }

  if (customId.startsWith("lang:pick:")) {
    const nextAction = customId.split(":")[2];
    const selected = interaction.data?.values?.[0];
    if (!selected || !isLocaleCode(selected)) {
      return ephemeralText("❌ Invalid language selection.");
    }
    await setUserLocale(env, actor.id, selected);
    if (nextAction === "search") {
      return buildSearchModal(copy, selected);
    }
    return {
      type: RESPONSE_UPDATE_MESSAGE,
      data: {
        content: `✅ ${formatCopy(copy.languageSaved, { lang: formatLocaleLabel(selected) })}`,
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 1,
                label: `🌍 ${copy.btnSuggest}`,
                custom_id: `search:again:${selected}`,
              },
            ],
          },
        ],
        allowed_mentions: { parse: [] },
      },
    };
  }

  if (customId.startsWith("search:again:")) {
    const locale = customId.split(":")[2];
    if (!locale || !isLocaleCode(locale)) {
      return ephemeralText("❌ Invalid language.");
    }
    return buildSearchModal(copy, locale);
  }

  if (customId.startsWith("search:pick:")) {
    const locale = customId.split(":")[2];
    const entryId = interaction.data?.values?.[0];
    if (!locale || !isLocaleCode(locale) || !entryId) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const catalog = await getCatalog(env, locale);
    const entry = catalog?.byId.get(entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    return {
      type: RESPONSE_UPDATE_MESSAGE,
      data: {
        ...buildPreviewMessage(copy, locale, entry),
        content: "",
      },
    };
  }

  if (customId.startsWith("preview:edit:")) {
    const [, , locale, entryId] = customId.split(":");
    if (!locale || !isLocaleCode(locale) || !entryId) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const catalog = await getCatalog(env, locale);
    const entry = catalog?.byId.get(entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    return buildSuggestModal(copy, locale, entry.id, entry.v);
  }

  if (customId.startsWith("draft:fix:")) {
    const draftId = customId.slice("draft:fix:".length);
    const draft = await getDraft(env, draftId);
    if (!draft || draft.authorId !== actor.id) {
      return ephemeralText(`⚠️ ${copy.errDraftExpired}`);
    }
    return buildSuggestModal(copy, draft.locale, draft.entryId, draft.suggested, draft.reason);
  }

  if (customId.startsWith("rev:")) {
    const [, action, suggestionId] = customId.split(":");
    if (!suggestionId) {
      return ephemeralText("❌ Missing suggestion ID.");
    }
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion record expired or not found.");
    }
    if (!canReviewLocale(env, interaction.member, record.locale)) {
      return ephemeralText(
        `🔒 ${formatCopy(copy.errNoPermission, { lang: formatLocaleLabel(record.locale) })}`,
      );
    }

    if (action === "approve" || action === "retry") {
      const allowedStatus = action === "retry" ? "failed" : "pending";
      if (record.status !== allowedStatus) {
        return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
      }
      const applying: SuggestionRecord = {
        ...record,
        status: "applying",
        reviewerId: actor.id,
        reviewerName: actor.name,
        error: undefined,
        updatedAt: new Date().toISOString(),
      };
      await putSuggestion(env, applying);
      ctx.waitUntil(triggerApplyInBackground(env, applying, actor.id, actor.name));
      return {
        type: RESPONSE_UPDATE_MESSAGE,
        data: buildSuggestionCard(applying, getUiCopy("en")),
      };
    }

    if (action === "edit") {
      if (record.status !== "pending") {
        return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
      }
      return {
        type: RESPONSE_MODAL,
        data: {
          custom_id: `modal:rev_edit:${record.id}`,
          title: formatCopy(copy.editModalTitle, { lang: formatLocaleLabel(record.locale) }).slice(
            0,
            45,
          ),
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: "value",
                  style: 2,
                  label: copy.suggestInputLabel.slice(0, 45),
                  required: true,
                  min_length: 1,
                  max_length: 4000,
                  value: record.suggested.slice(0, 4000),
                },
              ],
            },
          ],
        },
      };
    }

    if (action === "reject") {
      if (record.status !== "pending" && record.status !== "failed") {
        return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
      }
      return {
        type: RESPONSE_MODAL,
        data: {
          custom_id: `modal:rev_reject:${record.id}`,
          title: copy.rejectModalTitle.slice(0, 45),
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: "reason",
                  style: 1,
                  label: copy.rejectReasonLabel.slice(0, 45),
                  required: false,
                  max_length: 250,
                },
              ],
            },
          ],
        },
      };
    }
  }

  return ephemeralText("❌ Unknown action.");
}

async function handleModalSubmit(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  const copy = getUiCopy(interaction.locale);
  const customId = interaction.data?.custom_id ?? "";
  const values = extractModalValues(interaction.data?.components);
  const actor = getActor(interaction);

  if (customId.startsWith("modal:search:")) {
    const locale = customId.slice("modal:search:".length);
    if (!isLocaleCode(locale)) {
      return ephemeralText("❌ Invalid language.");
    }
    const query = (values.query ?? "").trim();
    const catalog = await getCatalog(env, locale);
    if (!catalog) {
      return ephemeralText(
        `⚠️ ${formatCopy(copy.errCatalogNotSynced, { lang: formatLocaleLabel(locale) })}`,
      );
    }
    const matches = searchCatalog(catalog.bundle.entries, query, 25);
    if (matches.length === 0) {
      return {
        type: RESPONSE_CHANNEL_MESSAGE,
        data: {
          content: formatCopy(copy.searchNoResults, {
            query: query || "…",
            lang: formatLocaleLabel(locale),
          }),
          components: [
            {
              type: 1,
              components: [
                { type: 2, style: 1, label: `🔍 ${copy.btnSearchAgain}`, custom_id: `search:again:${locale}` },
                { type: 2, style: 2, label: `🌐 ${copy.btnChangeLang}`, custom_id: "panel:lang" },
              ],
            },
          ],
          flags: FLAG_EPHEMERAL,
          allowed_mentions: { parse: [] },
        },
      };
    }

    if (matches.length === 1 && matches[0]) {
      return {
        type: RESPONSE_CHANNEL_MESSAGE,
        data: buildPreviewMessage(copy, locale, matches[0].entry),
      };
    }

    return {
      type: RESPONSE_CHANNEL_MESSAGE,
      data: {
        content: formatCopy(copy.searchSelectHeader, {
          lang: formatLocaleLabel(locale),
          query,
        }),
        components: [
          {
            type: 1,
            components: [
              {
                type: 3,
                custom_id: `search:pick:${locale}`,
                placeholder: copy.searchSelectPlaceholder.slice(0, 100),
                options: matches.map((m) => formatSelectOption(m.entry)),
              },
            ],
          },
          {
            type: 1,
            components: [
              { type: 2, style: 2, label: `🔍 ${copy.btnSearchAgain}`, custom_id: `search:again:${locale}` },
              { type: 2, style: 2, label: `🌐 ${copy.btnChangeLang}`, custom_id: "panel:lang" },
            ],
          },
        ],
        flags: FLAG_EPHEMERAL,
        allowed_mentions: { parse: [] },
      },
    };
  }

  if (customId.startsWith("modal:suggest:")) {
    const [, , locale, entryId] = customId.split(":");
    if (!locale || !isLocaleCode(locale) || !entryId) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }
    const catalog = await getCatalog(env, locale);
    const entry = catalog?.byId.get(entryId);
    if (!entry) {
      return ephemeralText(`❌ ${copy.errNotFound}`);
    }

    const rawSuggested = values.value ?? "";
    const reason = (values.reason ?? "").trim();
    const validation = validateSuggestion(rawSuggested, entry.e, entry.v);
    if (!validation.ok) {
      if (validation.reason === "placeholder_mismatch") {
        const draftId = shortId();
        await putDraft(env, draftId, {
          locale,
          entryId: entry.id,
          suggested: rawSuggested,
          reason,
          authorId: actor.id,
          createdAt: new Date().toISOString(),
        });
        return {
          type: RESPONSE_CHANNEL_MESSAGE,
          data: {
            content: formatValidationError(copy, validation),
            components: [
              {
                type: 1,
                components: [
                  {
                    type: 2,
                    style: 1,
                    label: `✏️ ${copy.btnFixDraft}`,
                    custom_id: `draft:fix:${draftId}`,
                  },
                ],
              },
            ],
            flags: FLAG_EPHEMERAL,
            allowed_mentions: { parse: [] },
          },
        };
      }
      return ephemeralText(formatValidationError(copy, validation));
    }

    const waitSeconds = await checkAndSetCooldown(env, actor.id);
    if (waitSeconds > 0) {
      return ephemeralText(`⏳ ${formatCopy(copy.errCooldown, { seconds: waitSeconds })}`);
    }

    const channelId = resolveTargetChannelId(env, locale) ?? interaction.channel_id ?? null;
    if (!channelId) {
      return ephemeralText(`⚠️ ${copy.errNoChannelConfigured}`);
    }

    const suggestionId = shortId();
    const now = new Date().toISOString();
    const record: SuggestionRecord = {
      id: suggestionId,
      locale,
      crate: entry.c,
      key: entry.k,
      entryId: entry.id,
      context: entry.ctx,
      en: entry.e,
      current: entry.v,
      suggested: validation.normalized,
      reason,
      authorId: actor.id,
      authorName: actor.name,
      channelId,
      messageId: "",
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };

    const posted = await postChannelMessage(env, channelId, buildSuggestionCard(record, getUiCopy("en")));
    record.messageId = posted.id;
    await putSuggestion(env, record);
    await trackPendingSuggestion(env, locale, suggestionId, true);

    return ephemeralText(`✅ ${formatCopy(copy.submittedOk, { channelId })}`);
  }

  if (customId.startsWith("modal:rev_edit:")) {
    const suggestionId = customId.slice("modal:rev_edit:".length);
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion not found.");
    }
    if (!canReviewLocale(env, interaction.member, record.locale)) {
      return ephemeralText(
        `🔒 ${formatCopy(copy.errNoPermission, { lang: formatLocaleLabel(record.locale) })}`,
      );
    }
    if (record.status !== "pending") {
      return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
    }

    const editedValue = values.value ?? "";
    const validation = validateSuggestion(editedValue, record.en, record.current);
    if (!validation.ok) {
      return ephemeralText(formatValidationError(copy, validation));
    }

    const applying: SuggestionRecord = {
      ...record,
      suggested: validation.normalized,
      status: "applying",
      reviewerId: actor.id,
      reviewerName: actor.name,
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, applying);
    await editChannelMessage(
      env,
      applying.channelId,
      applying.messageId,
      buildSuggestionCard(applying, getUiCopy("en")),
    );
    ctx.waitUntil(triggerApplyInBackground(env, applying, actor.id, actor.name));

    return ephemeralText(`⏳ ${formatCopy(copy.cardApplying, { lang: formatLocaleLabel(record.locale) })}`);
  }

  if (customId.startsWith("modal:rev_reject:")) {
    const suggestionId = customId.slice("modal:rev_reject:".length);
    const record = await getSuggestion(env, suggestionId);
    if (!record) {
      return ephemeralText("❌ Suggestion not found.");
    }
    if (!canReviewLocale(env, interaction.member, record.locale)) {
      return ephemeralText(
        `🔒 ${formatCopy(copy.errNoPermission, { lang: formatLocaleLabel(record.locale) })}`,
      );
    }
    if (record.status !== "pending" && record.status !== "failed") {
      return ephemeralText(formatCopy(copy.errAlreadyProcessed, { status: record.status }));
    }

    const rejected: SuggestionRecord = {
      ...record,
      status: "rejected",
      reviewerId: actor.id,
      reviewerName: actor.name,
      rejectReason: (values.reason ?? "").trim() || undefined,
      updatedAt: new Date().toISOString(),
    };
    await putSuggestion(env, rejected);
    await trackPendingSuggestion(env, rejected.locale, rejected.id, false);
    await editChannelMessage(
      env,
      rejected.channelId,
      rejected.messageId,
      buildSuggestionCard(rejected, getUiCopy("en")),
    );

    return ephemeralText(`❌ Suggestion \`${rejected.id}\` rejected.`);
  }

  return ephemeralText("❌ Unknown modal submission.");
}

export async function handleInteraction(
  env: Env,
  interaction: DiscordInteraction,
  ctx: ExecutionContext,
): Promise<DiscordInteractionResponse> {
  if (interaction.type === INTERACTION_PONG) {
    return { type: RESPONSE_PONG };
  }
  if (interaction.type === INTERACTION_AUTOCOMPLETE) {
    return handleAutocomplete(env, interaction);
  }
  if (interaction.type === INTERACTION_COMMAND) {
    switch (interaction.data?.name) {
      case "translate":
        return handleTranslateCommand(env, interaction);
      case "translate-status":
        return handleTranslateStatusCommand(env, interaction, ctx);
      case "translate-setup":
        return handleTranslateSetupCommand(env, interaction);
      default:
        return ephemeralText("❌ Unknown command.");
    }
  }
  if (interaction.type === INTERACTION_COMPONENT) {
    return handleComponent(env, interaction, ctx);
  }
  if (interaction.type === INTERACTION_MODAL_SUBMIT) {
    return handleModalSubmit(env, interaction, ctx);
  }
  return ephemeralText("❌ Unsupported interaction type.");
}
