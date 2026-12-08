import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { SubscriptionRepository } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.repository';
import dayjs from 'dayjs';

export const X_ADDON_UNITS_TYPE = 'x_addon_units';
export const X_POSTS_TYPE = 'x_posts';

function unitsRowId(organizationId: string) {
  return `x-addon-units-${organizationId}`;
}

@Injectable()
export class XAddonService {
  constructor(
    private readonly _credits: PrismaRepository<'credits'>,
    private readonly _subscriptionRepository: SubscriptionRepository
  ) {}

  /** Feature is active only when a Dodo X add-on product id is configured. */
  isConfigured() {
    return !!process.env.DODO_ADDON_X;
  }

  postsPerUnit() {
    const n = Number(process.env.X_ADDON_POSTS_PER_UNIT || '100');
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
  }

  /** List price per add-on unit in dollars (same cadence as the parent plan). */
  unitPrice() {
    const n = Number(process.env.X_ADDON_UNIT_PRICE || '8');
    return Number.isFinite(n) && n >= 0 ? n : 5;
  }

  addonId() {
    return process.env.DODO_ADDON_X || '';
  }

  /** Start of the current subscription billing cycle (month or year). */
  private currentPeriodStart(
    subscriptionCreatedAt: Date,
    period: 'MONTHLY' | 'YEARLY' = 'MONTHLY'
  ) {
    const unit = period === 'YEARLY' ? 'year' : 'month';
    let date = dayjs(subscriptionCreatedAt);
    while (date.isBefore(dayjs())) {
      date = date.add(1, unit);
    }
    return date.subtract(1, unit);
  }

  async getUnits(organizationId: string): Promise<number> {
    const row = await this._credits.model.credits.findUnique({
      where: { id: unitsRowId(organizationId) },
    });
    return row?.credits || 0;
  }

  async setUnits(organizationId: string, quantity: number) {
    const q = Math.max(0, Math.floor(quantity || 0));
    await this._credits.model.credits.upsert({
      where: { id: unitsRowId(organizationId) },
      create: {
        id: unitsRowId(organizationId),
        organizationId,
        credits: q,
        type: X_ADDON_UNITS_TYPE,
      },
      update: {
        credits: q,
        type: X_ADDON_UNITS_TYPE,
      },
    });
    return q;
  }

  async getUsedPosts(organizationId: string): Promise<number> {
    // Count only posts in the current billing cycle so remaining credits
    // reset to the full allowance on renew (monthly or yearly).
    const subscription =
      await this._subscriptionRepository.getSubscriptionByOrganizationId(
        organizationId
      );
    const period =
      subscription?.period === 'YEARLY' ? 'YEARLY' : ('MONTHLY' as const);
    const from = subscription?.createdAt
      ? this.currentPeriodStart(subscription.createdAt, period)
      : dayjs().startOf('month');

    const load = await this._credits.model.credits.groupBy({
      by: ['organizationId'],
      where: {
        organizationId,
        type: X_POSTS_TYPE,
        createdAt: {
          gte: from.toDate(),
        },
      },
      _sum: { credits: true },
    });
    return load?.[0]?._sum?.credits || 0;
  }

  async status(organizationId: string) {
    const configured = this.isConfigured();
    const units = configured ? await this.getUnits(organizationId) : 0;
    const postsPerUnit = this.postsPerUnit();
    const allowance = units * postsPerUnit;
    const used = configured ? await this.getUsedPosts(organizationId) : 0;
    const remaining = Math.max(0, allowance - used);
    return {
      configured,
      units,
      postsPerUnit,
      unitPrice: this.unitPrice(),
      currency: 'USD',
      allowance,
      used,
      remaining,
      hasAddon: units > 0,
      canUseX: configured ? remaining > 0 : true,
    };
  }

  /**
   * Throw 402 when X add-on is required and the org has no remaining credits.
   * When DODO_ADDON_X is unset, X stays open (legacy behaviour).
   */
  async assertCanUseX(organizationId: string, needed = 1) {
    if (!this.isConfigured()) {
      return this.status(organizationId);
    }
    const s = await this.status(organizationId);
    if (s.remaining < needed) {
      throw new HttpException(
        {
          section: 'x_addon',
          action: 'create',
          message:
            s.units <= 0
              ? 'X posting requires the X add-on. Add it from Billing.'
              : 'X post credits are exhausted for this billing period. Buy more X add-on units on Billing.',
        },
        HttpStatus.PAYMENT_REQUIRED
      );
    }
    return s;
  }

  async reservePosts(organizationId: string, count: number) {
    if (!this.isConfigured() || count <= 0) {
      return;
    }
    await this.assertCanUseX(organizationId, count);
    await this._credits.model.credits.create({
      data: {
        organizationId,
        credits: count,
        type: X_POSTS_TYPE,
      },
    });
  }

  /** Quantity of X tweets in a createPost payload (thread messages count). */
  countXPostsFromBody(body: {
    type?: string;
    posts?: Array<{
      settings?: { __type?: string };
      value?: unknown[];
    }>;
  }) {
    if (body?.type === 'draft' || body?.type === 'update') {
      return 0;
    }
    let n = 0;
    for (const post of body?.posts || []) {
      const type = (post.settings as any)?.__type || '';
      if (String(type).split('-')[0].toLowerCase() !== 'x') {
        continue;
      }
      n += Math.max(1, (post.value || []).length);
    }
    return n;
  }
}
