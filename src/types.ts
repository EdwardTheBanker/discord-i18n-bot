export type CrateName =
  | "feature-bigpicture"
  | "feature-game"
  | "feature-library"
  | "feature-manage"
  | "feature-settings"
  | "irori"
  | "ui";

export type LocaleCode =
  | "cs"
  | "de"
  | "es"
  | "fr"
  | "it"
  | "nl"
  | "pl"
  | "pt"
  | "pt_BR"
  | "ro"
  | "sv"
  | "tr"
  | "ru"
  | "uk"
  | "ja"
  | "ko"
  | "zh_Hans"
  | "zh_Hant";

export interface CatalogEntry {
  id: string;
  c: CrateName;
  k: string;
  ctx: string;
  e: string;
  v: string;
  dup?: boolean;
}

export interface CatalogBundle {
  locale: LocaleCode;
  sha: string;
  generated_at: string;
  count: number;
  entries: CatalogEntry[];
}

export type SuggestionStatus =
  | "pending"
  | "applying"
  | "applied"
  | "unchanged"
  | "rejected"
  | "failed";

export interface SuggestionRecord {
  id: string;
  locale: LocaleCode;
  crate: CrateName;
  key: string;
  entryId: string;
  context: string;
  en: string;
  current: string;
  suggested: string;
  reason: string;
  authorId: string;
  authorName: string;
  channelId: string;
  messageId: string;
  status: SuggestionStatus;
  reviewerId?: string;
  reviewerName?: string;
  rejectReason?: string;
  prNumber?: number;
  prUrl?: string;
  commitSha?: string;
  error?: string;
  credited?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TranslatorMonthlyStat {
  month: string;
  count: number;
  locales: LocaleCode[];
}

export interface TranslatorStatEntry {
  userId: string;
  username: string;
  count: number;
  locales: LocaleCode[];
  monthly?: TranslatorMonthlyStat;
  roleGranted?: boolean;
  updatedAt: string;
}

export type TranslatorStatsMap = Record<string, TranslatorStatEntry>;

export interface ShoutoutAuthorSummary {
  userId: string;
  username: string;
  count: number;
  locales: LocaleCode[];
  unlockedRole?: boolean;
}

export interface ShoutoutQueueState {
  totalCount: number;
  authors: Record<string, ShoutoutAuthorSummary>;
  locales: LocaleCode[];
  newlyGrantedRoleUserIds: string[];
  lastApprovedAt?: string;
  lastSentAt?: string;
  variantIndex: number;
}

export interface DraftRecord {
  locale: LocaleCode;
  entryId: string;
  suggested: string;
  reason: string;
  authorId: string;
  createdAt: string;
  autoFixedValue?: string;
  autoFixedToToken?: string;
}

export interface ActiveEntryNotice {
  suggestionId: string;
  status: "pending" | "applied";
  suggested: string;
  authorName: string;
  prNumber?: number;
}

export interface ApplyResultPayload {
  suggestion_id: string;
  locale: LocaleCode;
  status: "applied" | "unchanged" | "failed";
  pr_number: number | null;
  pr_url: string | null;
  commit_sha: string | null;
  error: string | null;
  run_url: string;
}

export interface MergeSummaryPayload {
  locale: LocaleCode;
  slug: string;
  count: number;
  contributors: Array<{ id: string; name: string }>;
  pr_number?: number;
  pr_url?: string;
}

export interface Env {
  I18N_KV: KVNamespace;
  DISCORD_PUBLIC_KEY: string;
  DISCORD_APP_ID: string;
  DISCORD_BOT_TOKEN: string;
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  GITHUB_INSTALLATION_ID?: string;
  GITHUB_TOKEN?: string;
  CALLBACK_SECRET: string;
  GITHUB_REPO: string;
  COOLDOWN_SECONDS?: string;
  GUILD_ID?: string;
  DISCORD_DEFAULT_CHANNEL_ID?: string;
  GENERAL_CHANNEL_ID?: string;
  IDEAS_CHANNEL_ID?: string;
  BUG_REPORTS_CHANNEL_ID?: string;
  TRANSLATOR_ROLE_ID?: string;
  TRANSLATOR_ROLE_MIN_APPROVED?: string;
  SHOUTOUT_DEBOUNCE_MINUTES?: string;
  SHOUTOUT_COOLDOWN_HOURS?: string;
  REVIEWER_ROLE_IDS?: string;
  LOCALE_CHANNEL_MAP?: string;
  LOCALE_REVIEWER_ROLE_MAP?: string;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
}

export interface DiscordGuildMember {
  user?: DiscordUser & { bot?: boolean };
  joined_at: string;
  nick?: string | null;
}

export interface WelcomeWatcherStatus {
  ok: boolean;
  initialized: boolean;
  memberCount?: number;
  lastError?: string | null;
  checkedAt: string;
}

export interface DiscordMember {
  user?: DiscordUser;
  roles: string[];
  permissions?: string;
  nick?: string | null;
}

export interface DiscordOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  focused?: boolean;
}

export interface DiscordModalInnerComponent {
  type: number;
  custom_id?: string;
  value?: string;
  values?: string[];
}

export interface DiscordModalComponent {
  type: number;
  custom_id?: string;
  value?: string;
  values?: string[];
  component?: DiscordModalInnerComponent;
  components?: DiscordModalComponent[];
}

export interface DiscordInteractionData {
  id?: string;
  name?: string;
  custom_id?: string;
  component_type?: number;
  values?: string[];
  options?: DiscordOption[];
  components?: DiscordModalComponent[];
}

export interface DiscordInteraction {
  id: string;
  application_id: string;
  type: number;
  token: string;
  locale?: string;
  guild_id?: string;
  channel_id?: string;
  member?: DiscordMember;
  user?: DiscordUser;
  data?: DiscordInteractionData;
  message?: {
    id: string;
    channel_id: string;
  };
}

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  color?: number;
  fields?: DiscordEmbedField[];
  footer?: { text: string };
  url?: string;
}

export interface DiscordButton {
  type: 2;
  style: 1 | 2 | 3 | 4 | 5;
  label: string;
  custom_id?: string;
  url?: string;
  disabled?: boolean;
}

export interface DiscordSelectOption {
  label: string;
  value: string;
  description?: string;
  default?: boolean;
}

export interface DiscordStringSelect {
  type: 3;
  custom_id: string;
  placeholder?: string;
  options: DiscordSelectOption[];
  min_values?: number;
  max_values?: number;
  required?: boolean;
}

export interface DiscordTextInput {
  type: 4;
  custom_id: string;
  style: 1 | 2;
  label?: string;
  min_length?: number;
  max_length?: number;
  required?: boolean;
  value?: string;
  placeholder?: string;
}

export interface DiscordTextDisplay {
  type: 10;
  content: string;
}

export interface DiscordModalLabel {
  type: 18;
  label: string;
  description?: string;
  component: DiscordTextInput | DiscordStringSelect;
}

export interface DiscordActionRow {
  type: 1;
  components: Array<DiscordButton | DiscordStringSelect | DiscordTextInput>;
}

export type DiscordModalTopComponent =
  | DiscordActionRow
  | DiscordTextDisplay
  | DiscordModalLabel;

export interface DiscordMessagePayload {
  content?: string;
  embeds?: DiscordEmbed[];
  components?: DiscordActionRow[];
  flags?: number;
  allowed_mentions?: {
    parse: Array<"roles" | "users" | "everyone">;
    users?: string[];
  };
}

export interface DiscordInteractionResponse {
  type: number;
  data?:
    | DiscordMessagePayload
    | { choices: Array<{ name: string; value: string }> }
    | { custom_id: string; title: string; components: DiscordModalTopComponent[] };
}
