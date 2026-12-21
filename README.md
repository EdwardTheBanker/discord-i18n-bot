# Irori Discord i18n Bot

Cloudflare Worker (Discord HTTP Interactions + KV) that lets anyone in the Irori Discord server suggest translation improvements across all 18 translated locales without Git, JSON, or a GitHub account.

## How it works

1. **Zero-friction contribution:** Contributors click **Suggest translation** on the pinned panel in `#translations` (or run `/translate`). Their language is auto-detected from Discord (`interaction.locale`) and saved.
2. **Smart search & preview:** Searching supports accent-free matching, English source matching, and token matching for `{placeholder}` strings (e.g. searching `"Couldn't run Hollow Knight"` finds `"Couldn't run {name}"`). Duplicate strings display readable context breadcrumbs.
3. **Human-friendly validation:** Placeholders are checked before posting; if someone accidentally translates `{name}` to `{nome}`, their draft is saved for 10 minutes with a **Fix my text** button so nothing is lost.
4. **Discord review → rolling Draft PR:** Maintainers or per-language reviewers click **Approve**, **Edit & Approve**, or **Reject**. Approvals trigger `.github/workflows/discord-i18n.yml` in `irori-app/irori`, which updates a rolling Draft PR (`i18n/community-<slug>`) validated by `pr_rules.py --check-i18n`.
5. **Merge feedback & auto-sync:** When a maintainer squash-merges the PR on GitHub, the workflow updates the Cloudflare KV catalog and posts a thank-you notice in `#translations`.

## Setup

### 1. Create the Discord Application
1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and create an application.
2. Copy **Application ID** (`DISCORD_APP_ID`) and **Public Key** (`DISCORD_PUBLIC_KEY`).
3. Under **Bot**, create a bot user and copy its **Token** (`DISCORD_BOT_TOKEN`). No privileged gateway intents are needed (this bot uses HTTP Interactions only).
4. Invite the bot to the Irori server with scopes `bot` + `applications.commands` and permissions `Send Messages`, `Send Messages in Threads`, `Embed Links`.

### 2. Create the GitHub App (`irori-translator-bot`)
1. Under the `irori-app` organization settings → **Developer settings** → **GitHub Apps**, create a new app (disable Webhook).
2. Grant repository permissions: **Contents: Read and write** and **Pull requests: Read and write**.
3. Generate a private key (`.pem` — both PKCS#1 and PKCS#8 are supported directly) and note the **App ID** (`GITHUB_APP_ID`).
4. Install the app only on `irori-app/irori` and copy the **Installation ID** from the installation URL (`GITHUB_INSTALLATION_ID`).

### 3. Deploy to Cloudflare Workers
```bash
npm ci
npx wrangler kv namespace create I18N_KV
# Paste the generated namespace ID into wrangler.toml
```

Edit `[vars]` in `wrangler.toml`:
- `DISCORD_DEFAULT_CHANNEL_ID`: ID of `#translations`
- `REVIEWER_ROLE_IDS`: comma-separated Discord role IDs allowed to approve any language
- `LOCALE_CHANNEL_MAP` *(optional)*: JSON map of locale code → channel/thread ID
- `LOCALE_REVIEWER_ROLE_MAP` *(optional)*: JSON map of locale code → array of reviewer role IDs

Set Worker secrets:
```bash
# Generate a shared 32-byte random hex secret for CALLBACK_SECRET
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put DISCORD_APP_ID
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY
npx wrangler secret put GITHUB_INSTALLATION_ID
npx wrangler secret put CALLBACK_SECRET

npm run deploy
```

Set the Discord **Interactions Endpoint URL** in the Developer Portal to:
`https://<your-worker>.workers.dev/interactions`

### 4. Register commands & post the pinned panel
```bash
DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... npm run register-commands
```
In `#translations`, run `/translate-setup` and pin the posted message.

### 5. Configure secrets in `irori-app/irori` and run initial sync
Add these repository secrets in `irori-app/irori`:
- `IRORI_I18N_APP_ID` (same as `GITHUB_APP_ID`)
- `IRORI_I18N_APP_PRIVATE_KEY` (same `.pem` private key)
- `DISCORD_I18N_WORKER_URL` (`https://<your-worker>.workers.dev`)
- `DISCORD_I18N_CALLBACK_SECRET` (same value as `CALLBACK_SECRET`)

Finally, open **Actions → Discord i18n → Run workflow** (`locale: all`) once to seed all 18 locales into Cloudflare KV.

## Local Development & Tests

```bash
npm run typecheck
npm test
npm run dry-run
```
