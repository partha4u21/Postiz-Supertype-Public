import { BadRequestException, HttpException } from '@nestjs/common';
import dayjs from 'dayjs';
import { Webhook } from 'standardwebhooks';
import {
  PaymentInvoice,
  PaymentPlatform,
  PaymentProvider,
  PaymentProviderAbstract,
} from '@gitroom/nestjs-libraries/services/payment/payment.provider.interface';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { BillingSubscribeDto } from '@gitroom/nestjs-libraries/dtos/billing/billing.subscribe.dto';
import { Organization } from '@prisma/client';
import { DODO_PROVIDER } from '@gitroom/nestjs-libraries/services/payment/payment.providers';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { XAddonService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/x-addon.service';

type BillingTier = 'NANO' | 'STANDARD' | 'TEAM' | 'PRO' | 'ULTIMATE';
type Period = 'MONTHLY' | 'YEARLY';

function dodoBaseUrl() {
  const env = (process.env.DODO_PAYMENTS_ENVIRONMENT || 'test_mode')
    .toLowerCase()
    .trim();
  // Accept live|live_mode for production; everything else (testing/test/test_mode) → test.
  return env === 'live' || env === 'live_mode'
    ? 'https://live.dodopayments.com'
    : 'https://test.dodopayments.com';
}

async function dodoFetch<T = any>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY;
  if (!apiKey) {
    throw new HttpException('Dodo Payments is not configured', 400);
  }

  const response = await fetch(`${dodoBaseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new HttpException(
      `Dodo API ${path} failed (${response.status}): ${text}`,
      response.status >= 400 && response.status < 500 ? response.status : 500
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

@PaymentProvider({ provider: DODO_PROVIDER })
export class DodoPaymentsProvider extends PaymentProviderAbstract {
  platform: PaymentPlatform = 'web';

  constructor(
    private _subscriptionService: SubscriptionService,
    private _organizationService: OrganizationService,
    private _userService: UsersService,
    private _xAddonService: XAddonService
  ) {
    super();
  }

  private xAddonQuantityFromBody(body: BillingSubscribeDto) {
    const q = Number((body as any)?.xAddonQuantity ?? 0);
    if (!Number.isFinite(q) || q <= 0) {
      return 0;
    }
    return Math.min(1000, Math.floor(q));
  }

  private xAddonCart(quantity: number) {
    const addonId = this._xAddonService.addonId();
    if (!addonId || quantity <= 0) {
      return undefined;
    }
    return [{ addon_id: addonId, quantity }];
  }

  private async syncXAddonFromSubscriptionData(
    organizationId: string | undefined,
    data: any
  ) {
    if (!organizationId || !this._xAddonService.isConfigured()) {
      return;
    }
    const addonId = this._xAddonService.addonId();
    let addons: any[] = Array.isArray(data?.addons) ? data.addons : [];
    // Some webhook payloads omit addons — refresh from the subscription API.
    if (
      (!addons || addons.length === 0) &&
      data?.subscription_id &&
      process.env.DODO_PAYMENTS_API_KEY
    ) {
      try {
        const full = await dodoFetch<any>(
          `/subscriptions/${encodeURIComponent(data.subscription_id)}`
        );
        if (Array.isArray(full?.addons)) {
          addons = full.addons;
        }
      } catch {
        /* keep empty */
      }
    }
    const match = addons.find(
      (a) => a?.addon_id === addonId || a?.id === addonId
    );
    const qty = Math.max(0, Math.floor(Number(match?.quantity) || 0));
    await this._xAddonService.setUnits(organizationId, qty);
  }

  private productId(billing: BillingTier, period: Period): string {
    const key = `DODO_PRODUCT_${billing}_${period}`;
    const id = process.env[key];
    if (!id) {
      throw new HttpException(
        `Missing Dodo product id env var ${key}. Create the product in Dodo and set the id.`,
        400
      );
    }
    return id;
  }

  private parseProductId(productId: string): {
    billing: BillingTier;
    period: Period;
  } {
    const tiers: BillingTier[] = ['NANO', 'STANDARD', 'TEAM', 'PRO', 'ULTIMATE'];
    const periods: Period[] = ['MONTHLY', 'YEARLY'];

    for (const billing of tiers) {
      for (const period of periods) {
        if (process.env[`DODO_PRODUCT_${billing}_${period}`] === productId) {
          return { billing, period };
        }
      }
    }

    throw new HttpException(
      `Unknown Dodo product id: ${productId}. Map it via DODO_PRODUCT_<TIER>_<PERIOD>.`,
      400
    );
  }

  private cancelAtUnix(subscription: {
    cancel_at_next_billing_date?: boolean | null;
    next_billing_date?: string | null;
    status?: string;
  }): number | null {
    if (
      subscription.cancel_at_next_billing_date &&
      subscription.next_billing_date
    ) {
      return dayjs(subscription.next_billing_date).unix();
    }
    if (
      subscription.status === 'cancelled' ||
      subscription.status === 'expired'
    ) {
      return dayjs().unix();
    }
    return null;
  }

  private isActiveStatus(status?: string) {
    return status === 'active' || status === 'trialing' || status === 'past_due';
  }

  private headerValue(
    headers: Record<string, string | string[] | undefined>,
    name: string
  ) {
    const value = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(value)) {
      return value[0] || '';
    }
    return value || '';
  }

  async validateWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ) {
    const secret = process.env.DODO_PAYMENTS_WEBHOOK_KEY;
    if (!secret) {
      throw new HttpException('Dodo webhook key is not configured', 400);
    }

    const webhook = new Webhook(secret);
    const payload = rawBody.toString('utf8');

    try {
      await webhook.verify(payload, {
        'webhook-id': this.headerValue(headers, 'webhook-id'),
        'webhook-signature': this.headerValue(headers, 'webhook-signature'),
        'webhook-timestamp': this.headerValue(headers, 'webhook-timestamp'),
      });
    } catch {
      throw new HttpException('Invalid Dodo webhook signature', 401);
    }

    return JSON.parse(payload);
  }

  async processWebhook(event: any) {
    const type = event?.type as string | undefined;
    if (!type) {
      return { ok: true };
    }

    switch (type) {
      case 'subscription.active':
      case 'subscription.updated':
      case 'subscription.renewed':
      case 'subscription.plan_changed':
      case 'subscription.past_due':
        return this.upsertFromSubscriptionPayload(event.data);
      case 'subscription.on_hold':
      case 'subscription.failed':
      case 'subscription.expired':
        return this.removeFromSubscriptionPayload(event.data);
      case 'subscription.cancelled':
        if (event.data?.cancel_at_next_billing_date) {
          return this.upsertFromSubscriptionPayload(event.data);
        }
        return this.removeFromSubscriptionPayload(event.data);
      default:
        return { ok: true };
    }
  }

  private async upsertFromSubscriptionPayload(data: any) {
    if (!data?.subscription_id || !data?.customer?.customer_id) {
      return { ok: true };
    }

    if (
      !this.isActiveStatus(data.status) &&
      !(data.status === 'cancelled' && data.cancel_at_next_billing_date)
    ) {
      return { ok: true };
    }

    const productId = data.product_id;
    if (!productId) {
      return { ok: true };
    }

    const { billing, period } = this.parseProductId(productId);
    const customerId = data.customer.customer_id as string;
    const metadata = data.metadata || {};
    // Prefer Dodo subscription_id so the return-URL ?subscription_id=… check works.
    const uniqueId = (data.subscription_id ||
      metadata.uniqueId ||
      metadata.check) as string;
    const orgId = metadata.organizationId as string | undefined;

    await this._subscriptionService.createOrUpdateSubscription(
      DODO_PROVIDER,
      data.status === 'trialing',
      uniqueId,
      customerId,
      pricing[billing].channel!,
      billing,
      period,
      this.cancelAtUnix(data),
      undefined,
      orgId
    );

    await this.syncXAddonFromSubscriptionData(orgId, data);

    return { ok: true };
  }

  private async removeFromSubscriptionPayload(data: any) {
    const customerId = data?.customer?.customer_id as string | undefined;
    if (!customerId) {
      return { ok: true };
    }

    const orgId = data?.metadata?.organizationId as string | undefined;
    if (orgId && this._xAddonService.isConfigured()) {
      await this._xAddonService.setUnits(orgId, 0);
    }

    await this._subscriptionService.deleteSubscription(
      customerId,
      DODO_PROVIDER
    );
    return { ok: true };
  }

  private async createOrGetCustomer(organization: Organization, userId: string) {
    if (organization.paymentId) {
      return organization.paymentId;
    }

    const user = await this._userService.getUserById(userId);
    const email =
      user.email.indexOf('@') > -1
        ? user.email
        : `${user.email}@supertype.in`;

    const customer = await dodoFetch<{ customer_id: string }>('/customers', {
      method: 'POST',
      body: JSON.stringify({
        email,
        name: organization.name || email,
      }),
    });

    await this._subscriptionService.updateCustomerId(
      organization.id,
      customer.customer_id
    );
    return customer.customer_id;
  }

  private async listCustomerSubscriptions(customerId: string) {
    const page = await dodoFetch<{ items?: any[] }>(
      `/subscriptions?customer_id=${encodeURIComponent(
        customerId
      )}&page_size=50`
    );
    return page.items || [];
  }

  private async getActiveDodoSubscription(organizationId: string) {
    const org = await this._organizationService.getOrgById(organizationId);
    if (!org?.paymentId) {
      return null;
    }

    const items = await this.listCustomerSubscriptions(org.paymentId);
    return (
      items.find((s) => this.isActiveStatus(s.status)) ||
      items.find((s) => s.status !== 'cancelled' && s.status !== 'expired') ||
      null
    );
  }

  override async subscribe(
    uniqueId: string,
    organizationId: string,
    userId: string,
    body: BillingSubscribeDto,
    allowTrial: boolean
  ) {
    const org = await this._organizationService.getOrgById(organizationId);
    if (!org) {
      throw new BadRequestException('Organization not found');
    }

    const current =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );

    if (current?.provider === DODO_PROVIDER) {
      return this.changePlan(organizationId, body);
    }

    const customerId = await this.createOrGetCustomer(org, userId);
    const productId = this.productId(
      body.billing as BillingTier,
      body.period as Period
    );
    // track cookie can be missing → avoid check=undefined on the return URL
    const checkId =
      uniqueId && uniqueId !== 'undefined' && uniqueId !== 'null'
        ? uniqueId
        : makeId(10);

    // Products are priced in USD. INR adaptive checkout has been failing in
    // Dodo test mode with opaque INVALID_REQUEST on both UPI and India cards.
    // Force USD so international test cards (4242…) hit the working rail.
    const billingCurrency = (
      process.env.DODO_BILLING_CURRENCY || 'USD'
    ).toUpperCase();

    const xAddonQuantity = this.xAddonQuantityFromBody(body);
    const addons = this.xAddonCart(xAddonQuantity);

    const session = await dodoFetch<{
      session_id: string;
      checkout_url?: string | null;
    }>('/checkouts', {
      method: 'POST',
      body: JSON.stringify({
        product_cart: [
          {
            product_id: productId,
            quantity: 1,
            ...(addons ? { addons } : {}),
          },
        ],
        customer: { customer_id: customerId },
        billing_currency: billingCurrency,
        // Let the hosted page adjust X add-on qty when the add-on is
        // attached to the Dodo product; our UI also sends xAddonQuantity.
        feature_flags: {
          allow_editing_addons: !!this._xAddonService.addonId(),
        },
        return_url:
          process.env.FRONTEND_URL +
          `/launches?onboarding=true&trialStart=true&check=${checkId}` +
          (body.utm ? `&utm_source=${body.utm}` : ''),
        metadata: {
          service: 'gitroom',
          provider: DODO_PROVIDER,
          billing: body.billing,
          period: body.period,
          uniqueId: checkId,
          organizationId,
          userId,
          xAddonQuantity: String(xAddonQuantity),
        },
        ...(allowTrial
          ? { subscription_data: { trial_period_days: 7 } }
          : {}),
      }),
    });

    if (!session.checkout_url) {
      throw new HttpException('Failed to create Dodo checkout session', 500);
    }

    return { url: session.checkout_url };
  }

  override async embedded(
    uniqueId: string,
    organizationId: string,
    userId: string,
    body: BillingSubscribeDto,
    allowTrial: boolean
  ) {
    // Hosted Dodo checkout — same redirect flow as subscribe
    return this.subscribe(uniqueId, organizationId, userId, body, allowTrial);
  }

  private async changePlan(organizationId: string, body: BillingSubscribeDto) {
    const active = await this.getActiveDodoSubscription(organizationId);
    if (!active?.subscription_id) {
      throw new BadRequestException('No active Dodo subscription found');
    }

    const productId = this.productId(
      body.billing as BillingTier,
      body.period as Period
    );

    // Only treat status=trialing as trial. Dodo keeps trial_period_days set
    // after the first paid renewal, so that field alone must not force do_not_bill.
    // During a real trial, do_not_bill switches plan now and bills the new price
    // on the next cycle (avoids failed immediate charges on $0 trial mandates).
    // Paid upgrades use difference_immediately so Pay Today is the exact plan
    // delta ($10/$20/$40) — not time-based prorated_immediately (±cents drift).
    const inTrial = active.status === 'trialing';
    const onHold = active.status === 'on_hold';
    const prorationBillingMode = onHold
      ? 'full_immediately'
      : inTrial
        ? 'do_not_bill'
        : 'difference_immediately';

    // Preserve existing X add-on qty unless the client sends xAddonQuantity.
    const hasExplicitX = (body as any)?.xAddonQuantity !== undefined;
    const xAddonQuantity = hasExplicitX
      ? this.xAddonQuantityFromBody(body)
      : await this._xAddonService.getUnits(organizationId);
    const addons = this._xAddonService.isConfigured()
      ? this.xAddonCart(xAddonQuantity) || []
      : undefined;

    try {
      const result = await dodoFetch<{
        payment_link?: string | null;
      }>(
        `/subscriptions/${encodeURIComponent(active.subscription_id)}/change-plan`,
        {
          method: 'POST',
          body: JSON.stringify({
            product_id: productId,
            quantity: 1,
            proration_billing_mode: prorationBillingMode,
            cancel_older_payment_link: true,
            ...(addons ? { addons } : {}),
            ...(onHold
              ? {
                  effective_at: 'immediately',
                  on_payment_failure: 'apply_change',
                }
              : {}),
          }),
        }
      );

      // Keep local entitlements in sync even before the webhook arrives.
      await this._subscriptionService.createOrUpdateSubscription(
        DODO_PROVIDER,
        inTrial && !onHold,
        active.subscription_id,
        active.customer?.customer_id ||
          (
            await this._organizationService.getOrgById(organizationId)
          )?.paymentId ||
          '',
        pricing[body.billing as BillingTier].channel!,
        body.billing as BillingTier,
        body.period as Period,
        this.cancelAtUnix(active),
        undefined,
        organizationId
      );

      if (hasExplicitX && this._xAddonService.isConfigured()) {
        await this._xAddonService.setUnits(organizationId, xAddonQuantity);
      }

      if (result?.payment_link) {
        return { url: result.payment_link };
      }

      return { id: active.subscription_id };
    } catch (error) {
      const msg = String(
        (error as any)?.response ||
          (error as any)?.message ||
          error ||
          ''
      );
      // Addon not attached to the plan product in Dodo — don't pretend it's a card issue.
      if (
        msg.includes('MISSING_ADDON_IDS') ||
        msg.includes('addon') ||
        msg.includes('Addon')
      ) {
        throw new HttpException(
          'X add-on is not attached to this plan product in Dodo. Open each subscription product and attach the X add-on, then retry.',
          400
        );
      }
      // Last resort: customer portal to fix the payment method / pay the invoice.
      try {
        const portal = await this.portalLink(organizationId);
        return { portal: portal.url };
      } catch {
        throw error;
      }
    }
  }

  /** Update only the X add-on quantity on the current subscription. */
  async updateXAddon(organizationId: string, quantity: number) {
    if (!this._xAddonService.isConfigured()) {
      throw new BadRequestException('X add-on is not configured');
    }

    const active = await this.getActiveDodoSubscription(organizationId);
    if (!active?.subscription_id || !active?.product_id) {
      throw new BadRequestException('No active Dodo subscription found');
    }

    const qty = Math.max(0, Math.floor(Number(quantity) || 0));
    const addons = this.xAddonCart(qty) || [];
    const inTrial = active.status === 'trialing';
    const onHold = active.status === 'on_hold';
    const prorationBillingMode = onHold
      ? 'full_immediately'
      : inTrial
        ? 'do_not_bill'
        : 'difference_immediately';

    const result = await dodoFetch<{
      payment_link?: string | null;
    }>(
      `/subscriptions/${encodeURIComponent(active.subscription_id)}/change-plan`,
      {
        method: 'POST',
        body: JSON.stringify({
          product_id: active.product_id,
          quantity: 1,
          proration_billing_mode: prorationBillingMode,
          cancel_older_payment_link: true,
          addons,
          ...(onHold
            ? {
                effective_at: 'immediately',
                on_payment_failure: 'apply_change',
              }
            : {}),
        }),
      }
    );

    await this._xAddonService.setUnits(organizationId, qty);

    if (result?.payment_link) {
      return { url: result.payment_link, units: qty };
    }

    return { id: active.subscription_id, units: qty };
  }

  override async prorate(organizationId: string, body: BillingSubscribeDto) {
    const active = await this.getActiveDodoSubscription(organizationId);
    if (!active?.subscription_id) {
      return { price: 0 };
    }

    // Still in a real trial → no charge today (plan change uses do_not_bill).
    if (active.status === 'trialing') {
      return { price: 0 };
    }

    const productId = this.productId(
      body.billing as BillingTier,
      body.period as Period
    );

    try {
      const preview = await dodoFetch<{
        immediate_charge?: {
          summary?: { total_amount?: number; currency?: string };
        };
      }>(
        `/subscriptions/${encodeURIComponent(
          active.subscription_id
        )}/change-plan/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            product_id: productId,
            quantity: 1,
            // Match changePlan: exact list-price delta, no unused-time factor.
            proration_billing_mode: 'difference_immediately',
          }),
        }
      );

      const cents = preview?.immediate_charge?.summary?.total_amount ?? 0;
      // Postiz UI expects dollars (Stripe uses /100). Show Dodo's amount as-is.
      return { price: cents / 100 };
    } catch {
      // Fallback estimate: new plan price − current plan price (never negative).
      const current = active.recurring_pre_tax_amount
        ? active.recurring_pre_tax_amount / 100
        : 0;
      const next =
        pricing[body.billing as BillingTier][
          body.period === 'YEARLY' ? 'year_price' : 'month_price'
        ] || 0;
      return { price: Math.max(0, next - current) };
    }
  }

  override async setToCancel(organizationId: string) {
    const active = await this.getActiveDodoSubscription(organizationId);
    if (!active?.subscription_id) {
      throw new BadRequestException('No active Dodo subscription found');
    }

    if (active.cancel_at_next_billing_date) {
      const updated = await dodoFetch<any>(
        `/subscriptions/${encodeURIComponent(active.subscription_id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ cancel_at_next_billing_date: false }),
        }
      );
      const cancelAt = this.cancelAtUnix(updated);
      await this._subscriptionService.updateCancelAt(organizationId, cancelAt);
      return {
        id: active.subscription_id,
        cancel_at: cancelAt ? new Date(cancelAt * 1000) : undefined,
      };
    }

    const updated = await dodoFetch<any>(
      `/subscriptions/${encodeURIComponent(active.subscription_id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ cancel_at_next_billing_date: true }),
      }
    );
    const cancelAt = this.cancelAtUnix(updated);
    await this._subscriptionService.updateCancelAt(organizationId, cancelAt);

    return {
      id: active.subscription_id,
      cancel_at: cancelAt ? new Date(cancelAt * 1000) : undefined,
    };
  }

  override async cancelAllSubscriptions(organizationId: string) {
    if (!process.env.DODO_PAYMENTS_API_KEY) {
      return;
    }

    const org = await this._organizationService.getOrgById(organizationId);
    if (!org?.paymentId) {
      return;
    }

    const items = await this.listCustomerSubscriptions(org.paymentId);
    for (const sub of items) {
      if (sub.status === 'cancelled' || sub.status === 'expired') {
        continue;
      }
      try {
        await dodoFetch(
          `/subscriptions/${encodeURIComponent(sub.subscription_id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ status: 'cancelled' }),
          }
        );
      } catch {
        /* best effort on account deletion */
      }
    }

    await this._subscriptionService.deleteSubscription(
      org.paymentId,
      DODO_PROVIDER
    );
  }

  override async portalLink(organizationId: string) {
    const org = await this._organizationService.getOrgById(organizationId);
    if (!org?.paymentId) {
      throw new BadRequestException('No Dodo customer found');
    }

    const returnUrl = encodeURIComponent(
      (process.env.FRONTEND_URL || '') + '/billing'
    );
    const portal = await dodoFetch<{ link: string }>(
      `/customers/${encodeURIComponent(
        org.paymentId
      )}/customer-portal/session?send_email=false&return_url=${returnUrl}`,
      { method: 'POST' }
    );

    return { url: portal.link };
  }

  /**
   * End trial early and bill the first cycle now.
   * Dodo has no trial_end=now — change-plan with full_immediately charges
   * immediately and clears the trial window (same product, keep add-ons).
   */
  override async finishTrial(organization: Organization) {
    let active = await this.getActiveDodoSubscription(organization.id);
    if (!active?.subscription_id || !active?.product_id) {
      throw new BadRequestException('No active Dodo subscription found');
    }

    const org = await this._organizationService.getOrgById(organization.id);
    const customerId =
      (active.customer?.customer_id as string | undefined) ||
      org?.paymentId ||
      '';
    if (!customerId) {
      throw new BadRequestException('No Dodo customer found');
    }

    // Dodo blocks change-plan while cancel-at-period-end is set.
    if (active.cancel_at_next_billing_date) {
      active = await dodoFetch<any>(
        `/subscriptions/${encodeURIComponent(active.subscription_id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ cancel_at_next_billing_date: false }),
        }
      );
      await this._subscriptionService.updateCancelAt(organization.id, null);
    }

    // Keep current X add-on quantity when forcing the first charge.
    let addons: { addon_id: string; quantity: number }[] | undefined;
    if (this._xAddonService.isConfigured()) {
      const addonId = this._xAddonService.addonId();
      const fromSub = Array.isArray(active.addons)
        ? active.addons.find(
            (a: any) => a?.addon_id === addonId || a?.id === addonId
          )
        : null;
      const qty = Math.max(
        0,
        Math.floor(
          Number(fromSub?.quantity) ||
            (await this._xAddonService.getUnits(organization.id)) ||
            0
        )
      );
      addons = qty > 0 ? [{ addon_id: addonId, quantity: qty }] : [];
    }

    let result: { payment_link?: string | null; payment_id?: string | null };
    try {
      result = await dodoFetch<{
        payment_link?: string | null;
        payment_id?: string | null;
      }>(
        `/subscriptions/${encodeURIComponent(active.subscription_id)}/change-plan`,
        {
          method: 'POST',
          body: JSON.stringify({
            product_id: active.product_id,
            quantity: Math.max(1, Math.floor(Number(active.quantity) || 1)),
            proration_billing_mode: 'full_immediately',
            cancel_older_payment_link: true,
            ...(addons ? { addons } : {}),
          }),
        }
      );
    } catch (err) {
      // Fallback: pull next charge forward (Dodo rejects "now").
      const trialEnd = dayjs().add(2, 'minute').toISOString();
      await dodoFetch(
        `/subscriptions/${encodeURIComponent(active.subscription_id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ next_billing_date: trialEnd }),
        }
      );
      result = { payment_link: null };
    }

    if (result?.payment_link) {
      // Card needs action / update — Finish Trial UI only handles Stripe secrets.
      throw new Error('The subscription payment failed');
    }

    const { billing, period } = this.parseProductId(active.product_id);
    await this._subscriptionService.createOrUpdateSubscription(
      DODO_PROVIDER,
      false,
      active.subscription_id,
      customerId,
      pricing[billing].channel!,
      billing,
      period,
      null,
      undefined,
      organization.id
    );

    return { requiresAction: false };
  }

  override async getRenewalDate(organizationId: string) {
    const active = await this.getActiveDodoSubscription(organizationId);
    if (!active) {
      return { renewsAt: null, trialing: false, unpaid: false };
    }

    const org = await this._organizationService.getOrgById(organizationId);
    return {
      renewsAt: active.next_billing_date
        ? dayjs(active.next_billing_date).unix()
        : null,
      // Dodo keeps status=active during trials; local isTrailing is the source of truth.
      trialing: active.status === 'trialing' || !!org?.isTrailing,
      // Dodo moves a subscription here when a renewal charge does not go through.
      unpaid: ['past_due', 'on_hold', 'failed'].includes(active.status),
    };
  }

  override async getInvoices(
    organizationId: string
  ): Promise<PaymentInvoice[]> {
    const org = await this._organizationService.getOrgById(organizationId);
    if (!org?.paymentId) {
      return [];
    }

    const page = await dodoFetch<{ items?: any[] }>(
      `/payments?customer_id=${encodeURIComponent(org.paymentId)}&page_size=50`
    );

    return (page.items || []).map((payment: any) => {
      let billing: string | null = null;
      let period: string | null = null;
      try {
        const productId = payment.product_cart?.[0]?.product_id;
        if (productId) {
          const parsed = this.parseProductId(productId);
          billing = parsed.billing;
          period = parsed.period;
        }
      } catch {
        /* unmapped product */
      }

      return {
        id: payment.payment_id,
        number: payment.payment_id,
        tier: billing,
        period,
        description: billing
          ? `${billing} ${period || ''}`.trim()
          : payment.payment_id,
        amount: payment.total_amount ?? 0,
        currency: (payment.currency || 'USD').toLowerCase(),
        created: dayjs(payment.created_at).unix(),
        periodEnd: payment.created_at
          ? dayjs(payment.created_at).unix()
          : dayjs().unix(),
        status:
          payment.status === 'succeeded'
            ? 'paid'
            : payment.status === 'failed'
              ? 'failed'
              : payment.status === 'cancelled'
                ? 'void'
                : 'pending',
        downloadUrl: null,
        viewUrl: null,
      } satisfies PaymentInvoice;
    });
  }

  // Match Stripe's status codes used by CheckPayment: 0=pending, 1=failed, 2=ok
  override async checkSubscription(
    organizationId: string,
    subscriptionId: string
  ) {
    if (
      !subscriptionId ||
      subscriptionId === 'undefined' ||
      subscriptionId === 'null'
    ) {
      const current =
        await this._subscriptionService.getSubscriptionByOrganizationId(
          organizationId
        );
      return current?.provider === DODO_PROVIDER && current.subscriptionTier
        ? 2
        : 0;
    }

    const byId = await this._subscriptionService.checkSubscription(
      organizationId,
      subscriptionId
    );
    if (byId) {
      return 2;
    }

    // Webhook may have written the row under subscription_id already
    const current =
      await this._subscriptionService.getSubscriptionByOrganizationId(
        organizationId
      );
    if (
      current?.provider === DODO_PROVIDER &&
      (current.identifier === subscriptionId || !!current.subscriptionTier)
    ) {
      return 2;
    }

    return 0;
  }

  override async getPackages() {
    return {
      month: Object.entries(pricing)
        .filter(([key]) => key !== 'FREE')
        .map(([name, p]) => ({
          name,
          recurring: 'month',
          price: p.month_price,
        })),
      year: Object.entries(pricing)
        .filter(([key]) => key !== 'FREE')
        .map(([name, p]) => ({
          name,
          recurring: 'year',
          price: p.year_price,
        })),
    };
  }

  override async cancelSubscription(organizationId: string) {
    const active = await this.getActiveDodoSubscription(organizationId);
    if (!active?.subscription_id) {
      return { cancelled: false };
    }

    await dodoFetch(
      `/subscriptions/${encodeURIComponent(active.subscription_id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      }
    );

    const org = await this._organizationService.getOrgById(organizationId);
    if (org?.paymentId) {
      await this._subscriptionService.deleteSubscription(
        org.paymentId,
        DODO_PROVIDER
      );
    }

    return { cancelled: true };
  }
}
