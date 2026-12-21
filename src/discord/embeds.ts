import { formatEntryArea } from "../catalog/search";
import { formatLocaleLabel, LOCALES } from "../locales";
import type {
  CatalogEntry,
  DiscordActionRow,
  DiscordEmbed,
  DiscordMessagePayload,
  DiscordSelectOption,
  LocaleCode,
  MergeSummaryPayload,
  SuggestionRecord,
} from "../types";
import { formatCopy, type UiCopy } from "../ui-copy";
import { extractPlaceholders } from "../validation/i18n";

export const MISSING_LANGUAGE_VALUE = "__missing__";

const COLOR_BRAND = 0xff6b2c;
const COLOR_PENDING = 0xf59e0b;
const COLOR_APPLYING = 0x3b82f6;
const COLOR_SUCCESS = 0x22c55e;
const COLOR_REJECTED = 0x6b7280;
const COLOR_ERROR = 0xef4444;

function clipField(text: string, maxLen = 1000): string {
  const clean = text.trim();
  if (!clean) {
    return "—";
  }
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + "…";
}

function escapeBlock(text: string, maxLen = 960): string {
  return clipField(text.replace(/```/g, "'''"), maxLen);
}

function formatDiffBlock(previous: string, updated: string): string {
  const prevLines = escapeBlock(previous, 440)
    .split("\n")
    .map((line) => `- ${line}`);
  const nextLines = escapeBlock(updated, 440)
    .split("\n")
    .map((line) => `+ ${line}`);
  return `\`\`\`diff\n${[...prevLines, ...nextLines].join("\n")}\n\`\`\``;
}

export function buildLanguageSelectOptions(
  copy: UiCopy,
  currentLocale?: LocaleCode | null,
): DiscordSelectOption[] {
  const options: DiscordSelectOption[] = LOCALES.map((item) => ({
    label: `${item.flag} ${item.nativeName}`,
    value: item.code,
    description: item.code,
    default: item.code === currentLocale,
  }));
  options.push({
    label: copy.missingLanguageLabel.slice(0, 100),
    value: MISSING_LANGUAGE_VALUE,
    description: copy.missingLanguageDesc.slice(0, 100),
  });
  return options;
}

export function buildWelcomePanel(copy: UiCopy): DiscordMessagePayload {
  const embed: DiscordEmbed = {
    title: `🌍 ${copy.panelTitle}`,
    description: [
      copy.panelDesc,
      "",
      "1️⃣ Click **Suggest translation** below (your Discord language is detected automatically)",
      "2️⃣ Type a few words you saw in Irori — in your language or in English",
      "3️⃣ Pick the phrase, edit it directly, and submit — maintainers review and merge it into Irori",
      "",
      "💡 *Keep tokens inside `{...}` (such as `{name}` or `{count}`) unchanged in English. You can also use `/translate` anywhere.*",
    ].join("\n"),
    color: COLOR_BRAND,
  };
  const row: DiscordActionRow = {
    type: 1,
    components: [
      {
        type: 2,
        style: 1,
        label: `🌍 ${copy.btnSuggest}`,
        custom_id: "panel:suggest",
      },
      {
        type: 2,
        style: 2,
        label: `🌐 ${copy.btnChangeLang}`,
        custom_id: "panel:lang",
      },
    ],
  };
  return {
    embeds: [embed],
    components: [row],
    allowed_mentions: { parse: [] },
  };
}

export function buildStickyPanel(copy: UiCopy): DiscordMessagePayload {
  return {
    embeds: [
      {
        description: `🌍 ${copy.stickyDesc}`,
        color: COLOR_BRAND,
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 1,
            label: `🌍 ${copy.btnSuggest}`,
            custom_id: "panel:suggest",
          },
          {
            type: 2,
            style: 2,
            label: `🌐 ${copy.btnChangeLang}`,
            custom_id: "panel:lang",
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export function buildLanguagePicker(
  copy: UiCopy,
  nextAction: "search" | "save",
  currentLocale?: LocaleCode | null,
): DiscordMessagePayload {
  const row: DiscordActionRow = {
    type: 1,
    components: [
      {
        type: 3,
        custom_id: `lang:pick:${nextAction}`,
        placeholder: copy.pickLanguagePrompt.slice(0, 100),
        options: buildLanguageSelectOptions(copy, currentLocale),
      },
    ],
  };
  return {
    content: copy.pickLanguagePrompt,
    components: [row],
    flags: 64,
    allowed_mentions: { parse: [] },
  };
}

export function buildPreviewMessage(
  copy: UiCopy,
  locale: LocaleCode,
  entry: CatalogEntry,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(locale);
  const placeholders = extractPlaceholders(entry.e);
  const fields = [
    { name: "🇬🇧 English", value: `\`\`\`\n${escapeBlock(entry.e)}\n\`\`\`` },
    { name: langLabel, value: `\`\`\`\n${escapeBlock(entry.v)}\n\`\`\`` },
  ];
  if (placeholders.length > 0) {
    const tokenList = placeholders.map((p) => `\`{${p}}\``).join(", ");
    fields.push({
      name: "⚠️",
      value: formatCopy(copy.previewPlaceholderWarning, { tokens: tokenList }),
    });
  }

  const embed: DiscordEmbed = {
    title: formatCopy(copy.previewTitle, { lang: langLabel }),
    color: COLOR_BRAND,
    fields,
    footer: { text: `${formatEntryArea(entry)} • ${entry.k}` },
  };

  const row: DiscordActionRow = {
    type: 1,
    components: [
      {
        type: 2,
        style: 1,
        label: `✏️ ${copy.btnWriteSuggestion}`,
        custom_id: `preview:edit:${locale}:${entry.id}`,
      },
      {
        type: 2,
        style: 2,
        label: `🔍 ${copy.btnSearchAgain}`,
        custom_id: `search:again:${locale}`,
      },
      {
        type: 2,
        style: 2,
        label: `🌐 ${copy.btnChangeLang}`,
        custom_id: "panel:lang",
      },
    ],
  };

  return {
    embeds: [embed],
    components: [row],
    flags: 64,
    allowed_mentions: { parse: [] },
  };
}

export function buildSuggestionCard(
  record: SuggestionRecord,
  copy: UiCopy,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(record.locale);
  const area = record.context ? `${record.crate} › ${record.context}` : record.crate;

  let color = COLOR_PENDING;
  let statusLine = `🟡 ${copy.cardPendingFooter}`;

  switch (record.status) {
    case "pending":
      color = COLOR_PENDING;
      statusLine = `🟡 ${copy.cardPendingFooter}`;
      break;
    case "applying":
      color = COLOR_APPLYING;
      statusLine = `⏳ ${formatCopy(copy.cardApplying, { lang: langLabel })}`;
      break;
    case "applied":
      color = COLOR_SUCCESS;
      statusLine = `✅ ${formatCopy(copy.cardApplied, {
        reviewer: `@${record.reviewerName ?? "reviewer"}`,
        prNumber: record.prNumber ?? "?",
      })}`;
      break;
    case "unchanged":
      color = COLOR_SUCCESS;
      statusLine = `✅ ${formatCopy(copy.cardUnchanged, {
        reviewer: `@${record.reviewerName ?? "reviewer"}`,
      })}`;
      break;
    case "rejected":
      color = COLOR_REJECTED;
      statusLine = `❌ ${formatCopy(copy.cardRejected, {
        reviewer: `@${record.reviewerName ?? "reviewer"}`,
      })}${record.rejectReason ? ` — ${clipField(record.rejectReason, 200)}` : ""}`;
      break;
    case "failed":
      color = COLOR_ERROR;
      statusLine = `⚠️ ${formatCopy(copy.cardFailed, {
        error: clipField(record.error ?? "Unknown error", 250),
      })}`;
      break;
  }

  const fields = [
    { name: "🇬🇧 EN", value: `\`\`\`\n${escapeBlock(record.en, 500)}\n\`\`\`` },
    { name: "Change (- current / + suggested)", value: formatDiffBlock(record.current, record.suggested) },
  ];
  if (record.reason.trim()) {
    fields.push({ name: "Note", value: clipField(record.reason, 300) });
  }
  fields.push({
    name: "Status",
    value: statusLine,
  });

  const embed: DiscordEmbed = {
    title: `${langLabel} • ${record.key}`,
    description: `Suggested by **@${record.authorName}** (<@${record.authorId}>)`,
    color,
    fields,
    footer: { text: `${area} • ID ${record.id}` },
  };

  const components: DiscordActionRow[] = [];

  if (record.status === "pending") {
    components.push({
      type: 1,
      components: [
        { type: 2, style: 3, label: `✅ ${copy.btnApprove}`, custom_id: `rev:approve:${record.id}` },
        { type: 2, style: 1, label: `✏️ ${copy.btnEditApprove}`, custom_id: `rev:edit:${record.id}` },
        { type: 2, style: 4, label: `❌ ${copy.btnReject}`, custom_id: `rev:reject:${record.id}` },
      ],
    });
  } else if (record.status === "failed") {
    components.push({
      type: 1,
      components: [
        { type: 2, style: 1, label: `🔄 ${copy.btnRetry}`, custom_id: `rev:retry:${record.id}` },
        { type: 2, style: 4, label: `❌ ${copy.btnReject}`, custom_id: `rev:reject:${record.id}` },
      ],
    });
  } else if (record.prUrl) {
    components.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 5,
          label: `GitHub PR #${record.prNumber ?? ""}`.trim(),
          url: record.prUrl,
        },
      ],
    });
  }

  return {
    embeds: [embed],
    components,
    allowed_mentions: { parse: [] },
  };
}

export function buildMergedNotice(
  payload: MergeSummaryPayload,
  copy: UiCopy,
): DiscordMessagePayload {
  const langLabel = formatLocaleLabel(payload.locale);
  const mentionIds: string[] = [];
  const names: string[] = [];
  for (const person of payload.contributors) {
    if (person.id && /^\d+$/.test(person.id)) {
      mentionIds.push(person.id);
      names.push(`<@${person.id}>`);
    } else if (person.name) {
      names.push(`@${person.name}`);
    }
  }
  const contributors = names.length > 0 ? names.join(", ") : "community translators";
  const content = `🎉 ${formatCopy(copy.mergedNotice, {
    lang: langLabel,
    prNumber: payload.pr_number ?? "?",
    count: payload.count,
    contributors,
  })}`;

  const components: DiscordActionRow[] = [];
  if (payload.pr_url) {
    components.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 5,
          label: `View PR #${payload.pr_number ?? ""}`.trim(),
          url: payload.pr_url,
        },
      ],
    });
  }

  return {
    content,
    components,
    allowed_mentions: {
      parse: [],
      users: mentionIds.slice(0, 50),
    },
  };
}
