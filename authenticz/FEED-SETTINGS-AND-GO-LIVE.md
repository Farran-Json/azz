# Configurable feeds (migration 0005) and staging go-live checklist

## What is new
- Migration `cloudflare/migrations/0005_feed_settings.sql` adds `feed_settings` (additive; nothing existing is changed).
- API: `PUT /api/platform/orgs/:id/feeds` (admin or owner) with `{feature, mode, intervalMinutes}`.
  killfeed/hitfeed: mode `immediate` or `grouped`, interval 1/5/10/15/30/60 min. online: refresh 1/2/5/10/15 min.
  `GET /api/platform/orgs/:id` now returns `feedSettings` (defaults filled in).
- Cron: grouped mode holds events back and posts ONE summary per interval (count, up to 25 lines, "most active" player).
  A failed Discord post is retried, never lost. The online list still edits ONE message, at most once per interval.
  Defaults are unchanged (immediate, online refresh 1 min), so existing behaviour is preserved.
- Portal (Discord feeds tab): per feed, channel, Enabled switch, mode and interval. Base pings: enable/disable and channel.
- NOT done yet: heatmap image posting for platform tenants (the V28 heatmap code still exists in netlify/functions/discord-report.mjs).

## Go-live on STAGING (do not touch production DNS)
1. `npm test` (all green).
2. `npx wrangler login`
3. `npx wrangler d1 migrations apply authenticz --remote --config cloudflare/wrangler.toml` (applies 0001-0005).
4. Secrets (paste values when prompted, never in files):
   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN, DISCORD_PUBLIC_KEY, SESSION_SECRET,
   CREDENTIAL_KEY (32+ random characters; losing it makes stored Nitrado tokens unreadable),
   and for the original AuthenticZ server: NITRADO_TOKEN, SERVICE_ID, ADM_DIR, DISCORD_GUILD_ID, ADMIN_IDS, SITE_URL,
   DISCORD_WEBHOOK_* (as used by V28).
5. `npx wrangler deploy --config cloudflare/wrangler.toml`
6. Discord developer portal: redirect URI = your staging URL + the callback path used in `auth.js`;
   Interactions endpoint = staging `/api/discord`.
7. Open `/api/health` — expect `discordLogin`, `bot`, `credentialKey` all true.
8. Log in at `/platform`, create a workspace, paste Nitrado token + service ID, link your Discord server ID, pick channels, press "Send test".
9. Check the Discord feeds tab: switch killfeed to Grouped (5 min) and confirm one summary arrives.
10. Only after the checks in CLOUDFLARE-MIGRATION-STATUS.md pass and you approve: plan data import and DNS.

## Discord commands (V28 / AuthenticZ server, endpoint /api/discord)
New: `/usernamelink gamertag:<name>` (link in Discord, no website), `/usernameunlink`, `/traderprices [category] [search]`
(what players can BUY), `/tradesell [category] [search]` (what the trader PAYS players). Replies are private to the player.
Existing commands (`/balance /pay /top /take /give /bounty-*`) are unchanged; their "link on the website" hints now point to /usernamelink.
Price data lives in `netlify/lib/trader.mjs` (copied from `public/index.html`; update both when prices change).
Typed gamertags follow the website rules: max 3 per person, first come first served, a verified Xbox connection made at website login still wins.
**After deploying, re-register the commands** (Discord only learns new commands when the admin registration runs: `POST /api/admin/register`
while logged in as an admin) — new commands can take a minute to appear in Discord.
Not built yet: buying items from the trader inside Discord (needs an order/delivery flow like World Events).
