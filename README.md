# Supertype — modified Postiz source (AGPL-3.0)

This repository is the corresponding source for the modified version of
[Postiz](https://github.com/gitroomhq/postiz-app) that runs the Supertype
social-media scheduler at https://supertype.in. It is published to meet the
GNU Affero General Public License v3.0 (see [LICENSE](LICENSE)).

**Supertype is not affiliated with, sponsored by, or endorsed by Postiz or its
authors.** "Postiz" is used only to identify the upstream software.

## How the modified version is built

The modified image is the official Postiz container plus the files in this
repository. [`Dockerfile`](Dockerfile) starts from the upstream image, copies
the files under [`patches/`](patches) over the matching upstream files, applies
a few in-place source edits (the inline `node` scripts in the Dockerfile), and
rebuilds the backend, orchestrator and frontend.

Upstream base used for the current deployment:

```
ghcr.io/gitroomhq/postiz-app@sha256:60ea50479116d319b1feda4a74398492c251a5cae0cc1b9a1889ca64aa017397
(image created 2026-12-23)
```

To reproduce that exact build, replace the `FROM` line in the Dockerfile with
the digest above. Then:

```bash
docker build -t supertype-postiz .
```

### Brand assets are not included

The Supertype logo and icons are trademarks and are not part of this source
release. The Dockerfile copies them from `patches/public/`. Before building,
put your own images at these paths:

- `patches/public/favicon.ico`
- `patches/public/favicon.png`
- `patches/public/apple-touch-icon.png`
- `patches/public/logo.png`

## What we changed (last updated 2026-12-23)

| File | Change |
| --- | --- |
| `patches/pricing.ts` / `pricing.js` | AI features off. Supertype plans and prices, including the Nano plan and daily post limits. |
| `patches/first.billing.component.tsx` | Plan feature list without AI / Polotno items. |
| `patches/main.billing.component.tsx` | "Expand features" under the plan grid expands every plan card together. |
| `patches/frontend/media.component.tsx`, `patches/layouts/*` | Polotno design editor removed from the create-post UI. `billingEnabled` also turns on when Dodo Payments is configured. |
| `patches/payment/*` | Dodo Payments provider added beside Stripe. Dodo is used when `DODO_PAYMENTS_API_KEY` is set. |
| `patches/x-addon.service.ts`, `patches/billing.subscribe.dto.ts` | Optional X (Twitter) posting add-on with per-period credits. |
| `patches/onboarding.modal.tsx` | Removed the Connect Agents onboarding step. |
| `patches/settings.component.tsx`, `patches/frontend/public.component.tsx` | Removed Settings → Agents / MCP. Settings → API keeps the API key, rotate and payload wizard. |
| `patches/frontend/agents.layout.tsx`, `patches/top.menu.tsx` | `/agents` redirects to the calendar. Agent and Affiliate nav items removed. |
| `patches/auth/*` | Solana wallet login removed (UI and backend stub). Email / Google / Apple / Farcaster login unchanged. Supertype auth layout. |
| `patches/frontend/logo.tsx`, `patches/ui/logo-text.component.tsx`, `patches/frontend/logout.component.tsx`, `patches/helpers/testomonials.tsx`, `patches/layout.component.tsx` | Supertype branding. The Dockerfile also renames user-facing "Postiz" text to "Supertype". |
| `patches/frontend/gtm.component.tsx` | Google Tag Manager loader (container ID comes from `NEXT_PUBLIC_GTM_ID`). Paid conversions are sent only after the backend confirms the payment. |
| `patches/frontend/global-not-found.tsx` | Branded 404 page for the app (the Dockerfile enables Next.js `experimental.globalNotFound`). |
| `patches/proxy.ts`, `patches/check.payment.tsx` | Routing and billing checks adjusted for the Supertype deployment. |
| `patches/integrations/*`, `patches/frontend/show.all.providers.tsx`, `patches/frontend/add.provider.component.tsx` | Mastodon connects to any instance (instance URL field with server autocomplete; OAuth app auto-registered). Bluesky app-password hint. Add Channel list has a fixed display order. |
| `patches/email/email.service.ts` | Branded, table-based email layout for all emails. Activation, password-reset and team-invite emails get a button plus a fallback link; user-entered names are HTML-escaped. |
| `patches/temporal.register.ts` / `.js` | Retries Temporal search-attribute registration on boot. |
| `Dockerfile` (inline scripts) | Registers Dodo in the Nest modules, adds the `NANO` subscription tier, widens billing gates, gates X posting on add-on credits, normalizes `mastodon-custom` posts from the public API, switches activation / reset / invite emails to the branded bodies, renames user-facing "Postiz" text in backend emails and error messages, keeps normalized Mastodon instance URLs, points the self-hosted OAuth form at Settings → API, and rebrands user-facing text. |

No AI provider keys (OpenAI, fal.ai, etc.) are needed. The upstream backend
still contains its MCP routes; this version does not show them in the UI.

## License

Postiz is © its authors and licensed under AGPL-3.0. The modifications in this
repository are also licensed under AGPL-3.0. See [LICENSE](LICENSE).

Questions about this source: help@supertype.in
