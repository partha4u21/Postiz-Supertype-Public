# Scheduling-only Postiz fork based on the official image.
# Changes: AI quotas off, agent UI removed, Dodo Payments added (Stripe kept).
FROM ghcr.io/gitroomhq/postiz-app:latest

# Dodo webhook signature verification (Stripe SDK already in the image).
RUN cd /app && pnpm add standardwebhooks@^1.0.0

# --- Existing no-AI / pricing patches ---
COPY patches/pricing.ts /app/libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts
COPY patches/pricing.js /app/apps/backend/dist/libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.js
COPY patches/pricing.js /app/apps/orchestrator/dist/libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.js

COPY patches/onboarding.modal.tsx /app/apps/frontend/src/components/onboarding/onboarding.modal.tsx
COPY patches/settings.component.tsx /app/apps/frontend/src/components/layout/settings.component.tsx
COPY patches/frontend/public.component.tsx /app/apps/frontend/src/components/public-api/public.component.tsx
# Branded app 404 (multiple root layouts → only global-not-found applies).
COPY patches/frontend/global-not-found.tsx /app/apps/frontend/src/app/global-not-found.tsx
COPY patches/frontend/agents.layout.tsx "/app/apps/frontend/src/app/(app)/(site)/agents/layout.tsx"
COPY patches/top.menu.tsx /app/apps/frontend/src/components/layout/top.menu.tsx
COPY patches/first.billing.component.tsx /app/apps/frontend/src/components/billing/first.billing.component.tsx
COPY patches/main.billing.component.tsx /app/apps/frontend/src/components/billing/main.billing.component.tsx
COPY patches/proxy.ts /app/apps/frontend/src/proxy.ts
COPY patches/check.payment.tsx /app/apps/frontend/src/components/layout/check.payment.tsx
COPY patches/layout.component.tsx /app/apps/frontend/src/components/new-layout/layout.component.tsx

# --- Dodo Payments (Stripe code left intact) ---
COPY patches/payment/billing.enabled.ts /app/libraries/nestjs-libraries/src/services/payment/billing.enabled.ts
COPY patches/payment/payment.providers.ts /app/libraries/nestjs-libraries/src/services/payment/payment.providers.ts
COPY patches/payment/payment.provider.manager.ts /app/libraries/nestjs-libraries/src/services/payment/payment.provider.manager.ts
COPY patches/payment/dodo.provider.ts /app/libraries/nestjs-libraries/src/services/payment/providers/dodo.provider.ts

# --- X (Twitter) optional multi-qty add-on + post credits ---
COPY patches/x-addon.service.ts /app/libraries/nestjs-libraries/src/database/prisma/subscriptions/x-addon.service.ts
COPY patches/billing.subscribe.dto.ts /app/libraries/nestjs-libraries/src/dtos/billing/billing.subscribe.dto.ts

COPY patches/layouts/app.layout.tsx /app/apps/frontend/src/app/(app)/layout.tsx
COPY patches/layouts/provider.layout.tsx /app/apps/frontend/src/app/(provider)/layout.tsx
COPY patches/layouts/extension.layout.tsx /app/apps/frontend/src/app/(extension)/layout.tsx

# Supertype brand assets
COPY patches/public/favicon.ico /app/apps/frontend/public/favicon.ico
COPY patches/public/favicon.png /app/apps/frontend/public/favicon.png
COPY patches/public/apple-touch-icon.png /app/apps/frontend/public/apple-touch-icon.png
COPY patches/public/logo.png /app/apps/frontend/public/logo.png
COPY patches/frontend/logout.component.tsx /app/apps/frontend/src/components/layout/logout.component.tsx
COPY patches/frontend/gtm.component.tsx /app/apps/frontend/src/components/layout/gtm.component.tsx
COPY patches/frontend/logo.tsx /app/apps/frontend/src/components/new-layout/logo.tsx
COPY patches/ui/logo-text.component.tsx /app/apps/frontend/src/components/ui/logo-text.component.tsx
COPY patches/auth/layout.tsx /app/apps/frontend/src/app/(app)/auth/layout.tsx
COPY patches/auth/register.tsx /app/apps/frontend/src/components/auth/register.tsx
COPY patches/auth/login.tsx /app/apps/frontend/src/components/auth/login.tsx
COPY patches/auth/wallet.provider.tsx /app/apps/frontend/src/components/auth/providers/wallet.provider.tsx
# Disable Solana wallet login (UI + API); Nest DI keeps the stub provider.
COPY patches/auth/wallet.provider.ts /app/apps/backend/src/services/auth/providers/wallet.provider.ts
# Branded email layout + activation/reset email bodies.
COPY patches/email/email.service.ts /app/libraries/nestjs-libraries/src/services/email.service.ts
COPY patches/helpers/testomonials.tsx /app/libraries/react-shared-libraries/src/helpers/testomonials.tsx

# --- Mastodon: any-instance connect (hide fixed mastodon via HIDDEN_PROVIDERS) ---
COPY patches/integrations/mastodon.custom.provider.ts /app/libraries/nestjs-libraries/src/integrations/social/mastodon.custom.provider.ts
COPY patches/integrations/integration.manager.ts /app/libraries/nestjs-libraries/src/integrations/integration.manager.ts
COPY patches/integrations/bluesky.provider.ts /app/libraries/nestjs-libraries/src/integrations/social/bluesky.provider.ts
COPY patches/frontend/show.all.providers.tsx /app/apps/frontend/src/components/new-launch/providers/show.all.providers.tsx
COPY patches/frontend/add.provider.component.tsx /app/apps/frontend/src/components/launches/add.provider.component.tsx
# Polotno / Design Media / Media Editor turned off (scheduling-only).
COPY patches/frontend/media.component.tsx /app/apps/frontend/src/components/media/media.component.tsx

# Temporal often flaps during compose boot; retry search-attribute registration
# instead of crashing Nest once and leaving nginx "healthy" with a dead API.
COPY patches/temporal.register.ts /app/libraries/nestjs-libraries/src/temporal/temporal.register.ts
COPY patches/temporal.register.js /app/apps/backend/dist/libraries/nestjs-libraries/src/temporal/temporal.register.js
COPY patches/temporal.register.js /app/apps/orchestrator/dist/libraries/nestjs-libraries/src/temporal/temporal.register.js

# Register DodoPaymentsProvider next to Stripe / RevenueCat.
RUN node <<'JS'
const fs = require('fs');
const files = [
  '/app/apps/backend/src/api/api.module.ts',
  '/app/libraries/nestjs-libraries/src/database/prisma/database.module.ts',
];
const importLine =
  "import { DodoPaymentsProvider } from '@gitroom/nestjs-libraries/services/payment/providers/dodo.provider';";
for (const path of files) {
  let text = fs.readFileSync(path, 'utf8');
  if (text.includes('DodoPaymentsProvider')) {
    console.log('already patched', path);
    continue;
  }
  text = text.replace(
    "import { RevenueCatProvider } from '@gitroom/nestjs-libraries/services/payment/providers/revenuecat.provider';",
    "import { RevenueCatProvider } from '@gitroom/nestjs-libraries/services/payment/providers/revenuecat.provider';\n" +
      importLine
  );
  text = text.replace(
    '    RevenueCatProvider,',
    '    RevenueCatProvider,\n    DodoPaymentsProvider,'
  );
  fs.writeFileSync(path, text);
  console.log('patched', path);
}
JS

# Register XAddonService in the global database module (exports mirror providers).
RUN node <<'JS'
const fs = require('fs');
const path = '/app/libraries/nestjs-libraries/src/database/prisma/database.module.ts';
let text = fs.readFileSync(path, 'utf8');
if (text.includes('XAddonService')) {
  console.log('XAddonService already registered');
  process.exit(0);
}
const importLine =
  "import { XAddonService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/x-addon.service';";
text = text.replace(
  "import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';",
  "import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';\n" +
    importLine
);
if (!text.includes('XAddonService,')) {
  text = text.replace(
    '    SubscriptionRepository,',
    '    SubscriptionRepository,\n    XAddonService,'
  );
}
fs.writeFileSync(path, text);
console.log('registered XAddonService');
JS

# Gate X connect + posts, and expose /billing/x-addon.
RUN node <<'JS'
const fs = require('fs');

function injectCtor(text, className, paramName, typeName) {
  if (text.includes(`private ${paramName}:`)) return text;
  const re = new RegExp(
    `(export class ${className}[\\s\\S]*?constructor\\s*\\([\\s\\S]*?)(\\n  \\)\\s*\\{)`
  );
  if (!re.test(text)) {
    console.log('ctor not found', className);
    return text;
  }
  return text.replace(re, (m, a, b) => {
    if (a.trimEnd().endsWith(',')) {
      return `${a}\n    private ${paramName}: ${typeName},${b}`;
    }
    return `${a},\n    private ${paramName}: ${typeName}${b}`;
  });
}

function ensureImport(text, importLine) {
  if (text.includes('XAddonService')) return text;
  return importLine + '\n' + text;
}

const xImport =
  "import { XAddonService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/x-addon.service';";

// --- integrations.controller ---
{
  const path = '/app/apps/backend/src/api/routes/integrations.controller.ts';
  let text = fs.readFileSync(path, 'utf8');
  text = ensureImport(text, xImport);
  text = injectCtor(text, 'IntegrationsController', '_xAddonService', 'XAddonService');
  const afterMigrate =
    "    const integrationProvider = this._integrationManager.getSocialIntegration(\n      migrateTo || integration\n    );";
  if (!text.includes('assertCanUseX')) {
    if (!text.includes(afterMigrate)) {
      throw new Error('integrations migrateTo anchor missing');
    }
    text = text.replace(
      afterMigrate,
      afterMigrate +
        `\n\n    if ((migrateTo || integration) === 'x') {\n      await this._xAddonService.assertCanUseX(org.id, 1);\n    }`
    );
  }
  fs.writeFileSync(path, text);
  console.log('patched integrations.controller X gate');
}

// --- posts.controller ---
{
  const path = '/app/apps/backend/src/api/routes/posts.controller.ts';
  let text = fs.readFileSync(path, 'utf8');
  text = ensureImport(text, xImport);
  text = injectCtor(text, 'PostsController', '_xAddonService', 'XAddonService');
  if (!text.includes('countXPostsFromBody')) {
    const old =
      "    const body = await this._postsService.mapTypeToPost(rawBody, org.id);\n    return this._postsService.createPost(org.id, body, 'WEB');";
    const neu =
      "    const body = await this._postsService.mapTypeToPost(rawBody, org.id);\n    const xNeeded = this._xAddonService.countXPostsFromBody(body);\n    if (xNeeded > 0) {\n      await this._xAddonService.reservePosts(org.id, xNeeded);\n    }\n    return this._postsService.createPost(org.id, body, 'WEB');";
    if (!text.includes(old)) {
      throw new Error('posts createPost anchor missing');
    }
    text = text.replace(old, neu);
  }
  fs.writeFileSync(path, text);
  console.log('patched posts.controller X credits');
}

// --- billing.controller ---
{
  const path = '/app/apps/backend/src/api/routes/billing.controller.ts';
  let text = fs.readFileSync(path, 'utf8');
  text = ensureImport(text, xImport);
  text = injectCtor(text, 'BillingController', '_xAddonService', 'XAddonService');
  if (!text.includes("'/x-addon'")) {
    // Upstream now guards /renewal with CheckPolicies; keep both shapes.
    const anchors = [
      "  @Get('/renewal')\n  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])\n  async getRenewal(@GetOrgFromRequest() org: Organization) {\n    return (await this.provider(org)).getRenewalDate(org.id);\n  }",
      "  @Get('/renewal')\n  async getRenewal(@GetOrgFromRequest() org: Organization) {\n    return (await this.provider(org)).getRenewalDate(org.id);\n  }",
    ];
    const anchor = anchors.find((a) => text.includes(a));
    if (!anchor) {
      throw new Error('billing renewal anchor missing');
    }
    text = text.replace(
      anchor,
      `${anchor}

  @Get('/x-addon')
  async getXAddon(@GetOrgFromRequest() org: Organization) {
    return this._xAddonService.status(org.id);
  }

  @Post('/x-addon')
  async updateXAddon(
    @GetOrgFromRequest() org: Organization,
    @Body() body: { quantity?: number }
  ) {
    const provider = await this.provider(org);
    if (typeof (provider as any).updateXAddon !== 'function') {
      throw new HttpException('X add-on is only available with Dodo billing', 400);
    }
    return (provider as any).updateXAddon(org.id, Number(body?.quantity) || 0);
  }`
    );
  }
  fs.writeFileSync(path, text);
  console.log('patched billing.controller x-addon routes');
}
JS

# Public API createPost → mapTypeToPost forces settings.__type = providerIdentifier.
# mastodon-custom is not in EmptySettings IsIn list, so API posts fail validation.
# Normalize to mastodon (workflow already uses __type.split('-')[0]).
RUN node <<'JS'
const fs = require('fs');
const path =
  '/app/libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts';
let text = fs.readFileSync(path, 'utf8');
const old = `settings: {
              ...(post.settings || ({} as any)),
              __type: integration.providerIdentifier,
            },`;
const neu = `settings: {
              ...(post.settings || ({} as any)),
              __type:
                integration.providerIdentifier === 'mastodon-custom'
                  ? 'mastodon'
                  : integration.providerIdentifier,
            },`;
if (!text.includes(old)) {
  console.log('mastodon-custom __type patch: pattern not found');
} else {
  text = text.replaceAll(old, neu);
  fs.writeFileSync(path, text);
  console.log('patched mapTypeToPost mastodon-custom __type');
}
const settingsPath =
  '/app/libraries/nestjs-libraries/src/dtos/posts/providers-settings/all.providers.settings.ts';
let settings = fs.readFileSync(settingsPath, 'utf8');
if (!settings.includes("name: 'mastodon-custom'")) {
  settings = settings.replace(
    "{ value: setEmpty, name: 'mastodon' },",
    "{ value: setEmpty, name: 'mastodon' },\n    { value: setEmpty, name: 'mastodon-custom' },"
  );
  fs.writeFileSync(settingsPath, settings);
  console.log('added mastodon-custom to EmptySettings providers');
}
JS

# Activation / password-reset emails: CTA button + fallback link instead of a
# bare "here" link (helpers live in patches/email/email.service.ts).
RUN node <<'JS'
const fs = require('fs');
const path = '/app/apps/backend/src/services/auth/auth.service.ts';
let text = fs.readFileSync(path, 'utf8');
const swaps = [
  [
    '`Click <a href="${process.env.FRONTEND_URL}/auth/activate/${obj.jwt}">here</a> to activate your account`',
    'activationEmailBody(`${process.env.FRONTEND_URL}/auth/activate/${obj.jwt}`)',
  ],
  [
    '`Click <a href="${process.env.FRONTEND_URL}/auth/activate/${jwt}">here</a> to activate your account`',
    'activationEmailBody(`${process.env.FRONTEND_URL}/auth/activate/${jwt}`)',
  ],
  [
    '`You have requested to reset your password. <br />Click <a href="${process.env.FRONTEND_URL}/auth/forgot/${resetValues}">here</a> to reset your password<br />The link will expire in 20 minutes`',
    'resetPasswordEmailBody(`${process.env.FRONTEND_URL}/auth/forgot/${resetValues}`)',
  ],
];
let applied = 0;
for (const [old, neu] of swaps) {
  if (text.includes(old)) {
    text = text.replace(old, neu);
    applied++;
  } else {
    console.log('auth email body patch: pattern not found:', old.slice(0, 60));
  }
}
const imp = "import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';";
if (applied && text.includes(imp)) {
  text = text.replace(
    imp,
    "import {\n  EmailService,\n  activationEmailBody,\n  resetPasswordEmailBody,\n} from '@gitroom/nestjs-libraries/services/email.service';"
  );
}
fs.writeFileSync(path, text);
console.log(`patched auth email bodies (${applied}/3)`);
JS

# Backend / orchestrator user-facing text: the frontend rebrand step below
# does not reach emails and API errors written by the backend. File-scoped so
# identifiers elsewhere are untouched; every "Postiz" in these files is text
# or a comment.
RUN node <<'JS'
const fs = require('fs');
const files = [
  '/app/apps/backend/src/api/routes/billing.controller.ts',
  '/app/apps/backend/src/api/routes/no.auth.integrations.controller.ts',
  '/app/apps/orchestrator/src/workflows/digest.email.workflow.ts',
  '/app/libraries/nestjs-libraries/src/database/prisma/users/users.service.ts',
  '/app/libraries/nestjs-libraries/src/database/prisma/organizations/organization.service.ts',
  '/app/libraries/nestjs-libraries/src/integrations/social/facebook.provider.ts',
  '/app/libraries/nestjs-libraries/src/integrations/social/threads.provider.ts',
  '/app/libraries/nestjs-libraries/src/integrations/social/discord.provider.ts',
  '/app/libraries/nestjs-libraries/src/integrations/social/tiktok.provider.ts',
  '/app/libraries/nestjs-libraries/src/integrations/social/tiktok.business.provider.ts',
];
let total = 0;
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.log('backend rebrand: missing', file);
    continue;
  }
  let s = fs.readFileSync(file, 'utf8');
  const before = s;
  s = s.replaceAll('`[Postiz] Your latest notifications`', '`Your latest Supertype notifications`');
  s = s.replaceAll("'Refund issued from Chatbase'", "'Refund issued (Supertype)'");
  s = s.replaceAll('https://postiz.com', 'https://supertype.in');
  s = s.replaceAll('Postiz', 'Supertype');
  if (s !== before) {
    fs.writeFileSync(file, s);
    total++;
  }
}
console.log(`backend rebrand: ${total} files`);

// Team invite: button + fallback link, names escaped (helper in email.service).
const orgPath =
  '/app/libraries/nestjs-libraries/src/database/prisma/organizations/organization.service.ts';
let org = fs.readFileSync(orgPath, 'utf8');
const oldInvite =
  '`${inviter} has invited you to join the "${org.name}" team.<br /><a href="${url}">Accept the invitation</a> to get started.<br />The link will expire in 2 days.`';
if (org.includes(oldInvite)) {
  org = org.replace(oldInvite, 'inviteEmailBody(inviter, org.name, url)');
  org = `import { inviteEmailBody } from '@gitroom/nestjs-libraries/services/email.service';\n` + org;
  fs.writeFileSync(orgPath, org);
  console.log('patched invite email body');
} else {
  console.log('invite email body patch: pattern not found');
}
JS

# Enable Next.js global-not-found (used by patches/frontend/global-not-found.tsx).
RUN node <<'JS'
const fs = require('fs');
const path = '/app/apps/frontend/next.config.js';
let text = fs.readFileSync(path, 'utf8');
if (text.includes('globalNotFound')) {
  console.log('globalNotFound already set');
} else if (text.includes('proxyTimeout: 90_000,')) {
  text = text.replace('proxyTimeout: 90_000,', 'proxyTimeout: 90_000,\n    globalNotFound: true,');
  fs.writeFileSync(path, text);
  console.log('enabled experimental.globalNotFound');
} else {
  console.log('globalNotFound patch: pattern not found');
}
JS

# Keep normalized instanceUrl from providers that return it (Mastodon custom).
# Upstream always overwrote with the raw query string, breaking hosts typed
# without https:// and preventing providers from canonicalizing the URL.
RUN node <<'JS'
const fs = require('fs');
const path = '/app/apps/backend/src/api/routes/integrations.controller.ts';
let text = fs.readFileSync(path, 'utf8');
const old = `const getExternalUrl = integrationProvider.externalUrl
        ? {
            ...(await integrationProvider.externalUrl(externalUrl)),
            instanceUrl: externalUrl,
          }
        : undefined;`;
const neu = `const externalDetails = integrationProvider.externalUrl
        ? await integrationProvider.externalUrl(externalUrl)
        : undefined;
      const getExternalUrl = externalDetails
        ? {
            ...externalDetails,
            instanceUrl:
              (externalDetails as { instanceUrl?: string }).instanceUrl ||
              externalUrl,
          }
        : undefined;`;
if (!text.includes(old)) {
  console.log('mastodon instanceUrl patch: pattern not found');
} else {
  text = text.replace(old, neu);
  // Log connect failures instead of swallowing them.
  text = text.replace(
    '} catch (err) {\n      return { err: true };\n    }',
    "} catch (err) {\n      console.error('getIntegrationUrl failed', integration, err);\n      return { err: true };\n    }"
  );
  fs.writeFileSync(path, text);
  console.log('patched integrations.controller instanceUrl + error log');
}
JS

# Treat Dodo API key as enabling billing (same gates as Stripe publishable key).
# Keep stripe.service.ts Stripe-only checks untouched.
RUN node <<'JS'
const fs = require('fs');
const paths = [
  '/app/apps/backend/src/api/routes/users.controller.ts',
  '/app/apps/backend/src/services/auth/permissions/permissions.service.ts',
  '/app/libraries/nestjs-libraries/src/database/prisma/organizations/organization.service.ts',
  '/app/libraries/nestjs-libraries/src/database/prisma/organizations/organization.repository.ts',
  '/app/libraries/nestjs-libraries/src/database/prisma/integrations/integration.service.ts',
];
const old = 'process.env.STRIPE_PUBLISHABLE_KEY';
const neu = '(process.env.STRIPE_PUBLISHABLE_KEY || process.env.DODO_PAYMENTS_API_KEY)';
for (const path of paths) {
  const text = fs.readFileSync(path, 'utf8');
  if (!text.includes(old)) {
    console.log('skip', path);
    continue;
  }
  fs.writeFileSync(path, text.split(old).join(neu));
  console.log('billing-gate patched', path);
}
JS

# Add NANO ($1) to SubscriptionTier. Keep BASIC if present so prisma db push
# does not try to drop the leftover Postgres enum label from the first rename.
RUN node <<'JS'
const fs = require('fs');
const path =
  '/app/libraries/nestjs-libraries/src/database/prisma/schema.prisma';
let text = fs.readFileSync(path, 'utf8');
if (text.includes('NANO')) {
  console.log('SubscriptionTier already has NANO');
  process.exit(0);
}
const variants = [
  `enum SubscriptionTier {
  STANDARD
  PRO
  TEAM
  ULTIMATE
}`,
  `enum SubscriptionTier {
  BASIC
  STANDARD
  PRO
  TEAM
  ULTIMATE
}`,
];
const neu = `enum SubscriptionTier {
  NANO
  BASIC
  STANDARD
  PRO
  TEAM
  ULTIMATE
}`;
let replaced = false;
for (const old of variants) {
  if (text.includes(old)) {
    text = text.replace(old, neu);
    replaced = true;
    break;
  }
}
if (!replaced) {
  throw new Error('SubscriptionTier enum block not found for NANO patch');
}
fs.writeFileSync(path, text);
console.log('added NANO to SubscriptionTier (kept BASIC for DB compat)');
JS

# Widen subscription billing unions so NANO type-checks (service + repository).
# Sentinel first so FREE|STANDARD… is not a substring of the paid-only union.
RUN node <<'JS'
const fs = require('fs');
const paid = "'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE'";
const paidWithNano = "'NANO' | 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE'";
const freeWithNano = "'FREE' | 'NANO' | 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE'";
function patch(path) {
  let text = fs.readFileSync(path, 'utf8');
  if (!text.includes(paid) && !text.includes("'FREE' | 'STANDARD'")) {
    throw new Error('billing unions not found: ' + path);
  }
  const before = text;
  text = text.split(paid).join('__PAID_TIERS__');
  const paidHits = before.split(paid).length - 1;
  text = text.split("'FREE' | __PAID_TIERS__").join(freeWithNano);
  text = text.split('__PAID_TIERS__').join(paidWithNano);
  fs.writeFileSync(path, text);
  console.log('NANO unions patched', path, { paidHits });
}
patch(
  '/app/libraries/nestjs-libraries/src/database/prisma/subscriptions/subscription.service.ts'
);
patch(
  '/app/libraries/nestjs-libraries/src/database/prisma/subscriptions/subscription.repository.ts'
);
JS

WORKDIR /app
ENV NODE_OPTIONS=--max-old-space-size=8192
# Regenerate Prisma client after enum change, then rebuild Nest dist.
RUN cd /app && pnpm exec prisma generate --schema=libraries/nestjs-libraries/src/database/prisma/schema.prisma
RUN pnpm run build:backend

# Rebuild orchestrator dist copies of shared payment libs used at runtime.
RUN pnpm run build:orchestrator || true

# Official MCP connectors still offer "Use self-hosted". Point that form at
# Settings → API; the Agents / Dev tab and MCP URL are gone.
RUN node <<'JS'
const fs = require('fs');
const path = '/app/apps/frontend/src/components/oauth/self.hosted.component.tsx';
let text = fs.readFileSync(path, 'utf8');
const placeholder = 'Settings > Agents / Dev on your instance';
if (text.includes(placeholder)) {
  text = text.replace(placeholder, 'Settings > API on your instance');
}
const hint = `You can also paste the MCP URL from Settings &gt; Agents (Developers or
          Public API on older versions) in the Instance URL, it includes the key.`;
if (text.includes(hint)) {
  text = text.replace(hint, 'The key is under Settings &gt; API.');
}
fs.writeFileSync(path, text);
console.log('patched self-hosted API hint');
JS

# Rebrand user-facing "Postiz" → "Supertype" across the frontend + i18n.
# Keep package imports (@postiz/wallets) and technical deep links intact.
RUN node <<'JS'
const fs = require('fs');
const path = require('path');
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (/\.(tsx|ts|jsx|js|json)$/.test(ent.name)) out.push(p);
  }
  return out;
}
const roots = [
  '/app/apps/frontend/src',
  '/app/libraries/react-shared-libraries/src/translation/locales',
  '/app/libraries/react-shared-libraries/src/helpers',
];
let changed = 0;
for (const root of roots) {
  if (!fs.existsSync(root)) continue;
  for (const file of walk(root)) {
    let s = fs.readFileSync(file, 'utf8');
    const orig = s;
    s = s.replaceAll('@postiz/wallets', '@__KEEP_POSTIZ_WALLETS__');
    s = s.replaceAll('Postiz', 'Supertype');
    s = s.replaceAll('https://postiz.com/terms', 'https://supertype.in/terms.html');
    s = s.replaceAll('https://postiz.com/privacy', 'https://supertype.in/privacy.html');
    s = s.replaceAll("'/postiz.svg'", "'/logo.png'");
    s = s.replaceAll('"/postiz.svg"', '"/logo.png"');
    s = s.replaceAll("{'/postiz.svg'}", "{'/logo.png'}");
    s = s.replaceAll('data-domain="postiz.com"', 'data-domain="supertype.in"');
    s = s.replaceAll("'postiz.com'", "'supertype.in'");
    s = s.replaceAll('"postiz.com"', '"supertype.in"');
    s = s.replaceAll('#Postiz', '#Supertype');
    s = s.replaceAll('@__KEEP_POSTIZ_WALLETS__', '@postiz/wallets');
    if (s !== orig) {
      fs.writeFileSync(file, s);
      changed++;
    }
  }
}
console.log('rebranded files', changed);
JS

# Rebuild the Next.js frontend so UI / layout patches take effect.
WORKDIR /app/apps/frontend
ENV NEXT_TELEMETRY_DISABLED=1
RUN /app/node_modules/.bin/next build

WORKDIR /app
