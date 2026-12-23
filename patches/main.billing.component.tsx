'use client';

import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@gitroom/react/form/button';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Subscription } from '@prisma/client';
import { useDebouncedCallback } from 'use-debounce';
import ReactLoading from '@gitroom/frontend/components/layout/loading';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useToaster } from '@gitroom/react/toaster/toaster';
import clsx from 'clsx';
import { capitalize } from 'lodash';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { FAQComponent } from '@gitroom/frontend/components/billing/faq.component';
import { useBillingFeatures } from '@gitroom/frontend/components/billing/first.billing.component';
import { BillingHistory } from '@gitroom/frontend/components/billing/billing.history.component';
import useSWR, { useSWRConfig } from 'swr';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useRouter, useSearchParams } from 'next/navigation';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { Textarea } from '@gitroom/react/form/textarea';
import { useFireEvents } from '@gitroom/helpers/utils/use.fire.events';
import { useUtmUrl } from '@gitroom/helpers/utils/utm.saver';
import { useTrack } from '@gitroom/react/helpers/use.track';
import { TrackEnum } from '@gitroom/nestjs-libraries/user/track.enum';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { FinishTrial } from '@gitroom/frontend/components/billing/finish.trial';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { timer } from '@gitroom/helpers/utils/timer';
import { useDubClickId } from '@gitroom/frontend/components/layout/dubAnalytics';
import { gtagSendEvent } from '@gitroom/frontend/components/layout/gtm.component';
import { LogoutComponent } from '@gitroom/frontend/components/layout/logout.component';
import useCookie from 'react-use-cookie';
import { usePaymentAction } from '@gitroom/frontend/components/billing/use.payment.action';

type SubscriptionWithPlatform = Subscription & {
  platform?: 'web' | 'mobile';
};

export const Prorate: FC<{
  period: 'MONTHLY' | 'YEARLY';
  pack: 'STANDARD' | 'PRO';
}> = (props) => {
  const { period, pack } = props;
  const t = useT();
  const fetch = useFetch();
  const [price, setPrice] = useState<number | false>(false);
  const calculatePrice = useDebouncedCallback(async () => {
    setPrice(
      (
        await (
          await fetch('/billing/prorate', {
            method: 'POST',
            body: JSON.stringify({
              period,
              billing: pack,
            }),
          })
        ).json()
      ).price
    );
  }, 500);
  useEffect(() => {
    setPrice(false);
    calculatePrice();
  }, [period, pack]);
  // nothing is shown while the preview loads, the price is missing when it fails
  if (typeof price !== 'number') {
    return null;
  }
  return (
    <div className="animate-fadeIn">
      {t('pay_today', 'Pay Today')} ${Math.max(price, 0).toFixed(2)}
    </div>
  );
};

const creditTypes = ['ai_images', 'ai_videos', 'clipping_minutes'] as const;

const useLoadCredits = () => {
  const fetch = useFetch();
  return useCallback(
    async (
      type: (typeof creditTypes)[number]
    ): Promise<{ credits: number }> => {
      const response = await fetch(`/copilot/credits?type=${type}`);
      if (!response.ok) {
        throw new Error('Failed to load credits');
      }
      return response.json();
    },
    []
  );
};

const useCredits = (type: (typeof creditTypes)[number]) => {
  const loadCredits = useLoadCredits();
  return useSWR<{ credits: number }>(
    `/copilot/credits?type=${type}`,
    () => loadCredits(type),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );
};

const useRenewal = () => {
  const fetch = useFetch();
  return useSWR<{ renewsAt: number | null; trialing: boolean }>(
    '/billing/renewal',
    async () => {
      const response = await fetch('/billing/renewal');
      if (!response.ok) {
        throw new Error('Failed to load renewal date');
      }
      return response.json();
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );
};

type XAddonStatus = {
  configured: boolean;
  planAllowsX?: boolean;
  units: number;
  postsPerUnit: number;
  unitPrice: number;
  currency?: string;
  allowance: number;
  used: number;
  remaining: number;
  hasAddon: boolean;
  canUseX: boolean;
};

const useXAddon = () => {
  const fetch = useFetch();
  return useSWR<XAddonStatus>(
    '/billing/x-addon',
    async () => {
      const response = await fetch('/billing/x-addon');
      if (!response.ok) {
        throw new Error('Failed to load X add-on');
      }
      return response.json();
    },
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    }
  );
};

const XAddonBuyStep: FC<{
  data: XAddonStatus;
  onContinue: (quantity: number) => void;
  onCancel: () => void;
}> = ({ data, onContinue, onCancel }) => {
  const t = useT();
  const [quantity, setQuantity] = useState(0);
  const needsAddon = data.units <= 0;
  const posts = data.postsPerUnit;
  const unitPrice = Number(data.unitPrice) || 0;
  const chargeNow = Math.max(0, quantity) * unitPrice;

  return (
    <div className="flex flex-col gap-[16px] min-w-[320px] max-w-[420px]">
      <div className="text-[14px] text-textItemBlur">
        {needsAddon
          ? t(
              'billing_x_addon_buy_hint_required',
              'X posting is not included. Add posts now, or continue without X.'
            )
          : t(
              'billing_x_addon_buy_hint_optional',
              'Optional. Add more X posts to this purchase, or continue with your current balance.'
            )}
      </div>
      <div className="flex flex-col gap-[12px] rounded-[12px] border border-[#FFAC30]/50 bg-[#FFAC30]/10 px-[16px] py-[14px]">
        <div className="flex flex-col gap-[2px]">
          <div className="text-[15px] font-[600]">
            {t('billing_x_addon_title', 'X (Twitter) posts')}
          </div>
          {/* Price in JSX — i18next treats "$" + "{{" as nesting and drops the amount. */}
          <div className="text-[13px] text-[#FFAC30]">
            ${unitPrice.toFixed(2)} / {posts}{' '}
            {t('billing_x_addon_posts_label', 'posts')} ·{' '}
            {t('billing_x_addon_one_time', 'one-time')}
          </div>
        </div>
        <div className="flex items-center gap-[10px]">
          <button
            type="button"
            className="w-[36px] h-[36px] rounded-[8px] border border-[#FFAC30]/40 text-[18px] bg-newBgColorInner/60 shrink-0"
            onClick={() => setQuantity((q) => Math.max(0, q - 1))}
            aria-label="Decrease X posts"
          >
            −
          </button>
          <div className="min-w-[48px] text-center text-[16px] font-[600]">
            {quantity * posts}
          </div>
          <button
            type="button"
            className="w-[36px] h-[36px] rounded-[8px] border border-[#FFAC30]/40 text-[18px] bg-newBgColorInner/60 shrink-0"
            onClick={() => setQuantity((q) => Math.min(1000, q + 1))}
            aria-label="Increase X posts"
          >
            +
          </button>
          <div className="ms-auto text-end">
            <div className="text-[16px] font-[700] text-newTextColor tabular-nums">
              ${chargeNow.toFixed(2)}
            </div>
            <div className="text-[12px] text-textItemBlur">
              {t('billing_x_addon_one_time', 'one-time')}
            </div>
          </div>
        </div>
      </div>
      <div className="flex gap-[8px]">
        <Button className="flex-1" onClick={() => onContinue(quantity)}>
          {quantity > 0
            ? t('continue', 'Continue')
            : t('billing_x_addon_continue_yes', 'Proceed without X')}
        </Button>
        <Button className="flex-1" secondary={true} onClick={onCancel}>
          {t('cancel', 'Cancel')}
        </Button>
      </div>
    </div>
  );
};

/** Standalone X credits purchase — below package cards (also /billing#x-addon). */
const XAddonStandaloneCard: FC<{
  data: XAddonStatus;
  hasSubscription: boolean;
}> = ({ data, hasSubscription }) => {
  const t = useT();
  const fetch = useFetch();
  const toast = useToaster();
  const { mutate } = useSWRConfig();
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(false);
  const posts = data.postsPerUnit;
  const unitPrice = Number(data.unitPrice) || 0;
  const chargeNow = Math.max(0, quantity) * unitPrice;
  const nextUnits = (data.units || 0) + quantity;
  const nextAllowance = nextUnits * posts;

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (window.location.hash !== '#x-addon') {
      return;
    }
    const el = document.getElementById('x-addon');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const buy = useCallback(async () => {
    if (!hasSubscription) {
      toast.show(
        t(
          'billing_x_addon_need_plan',
          'Choose a plan above before adding X credits.'
        ),
        'warning'
      );
      return;
    }
    if (quantity <= 0) {
      return;
    }
    // Keep $ amount outside i18next {{ }} — nesting drops "$" + "{{price}}".
    if (
      !(await deleteDialog(
        `${t('billing_x_addon_confirm_buy_prefix', 'Add')} ${
          quantity * posts
        } ${t(
          'billing_x_addon_posts_label',
          'posts'
        )} ${t('billing_x_addon_confirm_buy_for', 'for')} $${chargeNow.toFixed(
          2
        )}? ${t(
          'billing_x_addon_confirm_buy_suffix',
          'Your card will be charged today.'
        )}`,
        t('billing_confirm_yes', 'Yes, continue'),
        t('billing_x_addon_buy_title', 'Add X posts')
      ))
    ) {
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/billing/x-addon', {
        method: 'POST',
        body: JSON.stringify({ quantity: nextUnits }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.show(
          (typeof result?.message === 'string' && result.message) ||
            t('billing_x_addon_buy_failed', 'Could not update X credits.'),
          'warning'
        );
        return;
      }
      if (result?.url) {
        window.location.href = result.url;
        return;
      }
      await mutate('/billing/x-addon');
      mutate('/billing/renewal');
      setQuantity(1);
      toast.show(
        t('billing_x_addon_buy_success', 'X credits updated successfully')
      );
    } catch {
      toast.show(
        t('billing_x_addon_buy_failed', 'Could not update X credits.'),
        'warning'
      );
    } finally {
      setLoading(false);
    }
  }, [
    chargeNow,
    fetch,
    hasSubscription,
    mutate,
    nextUnits,
    posts,
    quantity,
    t,
    toast,
  ]);

  return (
    <div
      id="x-addon"
      className="flex gap-[16px] rounded-[12px] border border-[#FFAC30]/40 bg-newBgColorInner shadow-previewShadow px-[24px] py-[20px] mobile:p-[16px]"
    >
      <div className="w-[48px] h-[48px] rounded-full bg-[#FFAC30]/15 text-[#FFAC30] flex items-center justify-center shrink-0 mobile:hidden">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      </div>
      <div className="flex-1 flex flex-col gap-[12px] min-w-0 max-w-[480px]">
        <div className="flex flex-col gap-[4px]">
          <div className="text-[16px] font-[600]">
            {t('billing_x_addon_title', 'X (Twitter) posts')}
          </div>
          <div className="text-[14px] text-textItemBlur">
            {data.units > 0 ? (
              <>
                {t('billing_x_addon_standalone_you_have', 'You have')}{' '}
                <span className="font-[600] text-newTextColor">
                  {data.remaining}
                </span>{' '}
                {t('billing_x_addon_standalone_of', 'of')}{' '}
                <span className="font-[600] text-newTextColor">
                  {data.allowance}
                </span>{' '}
                {t(
                  'billing_x_addon_standalone_left',
                  'X posts left this cycle. Buy more anytime.'
                )}
              </>
            ) : (
              t(
                'billing_x_addon_standalone_hint',
                'X is not included in your plan. Add post credits here — or skip and buy later.'
              )
            )}
          </div>
        </div>
        <div className="flex flex-col gap-[12px] rounded-[12px] border border-[#FFAC30]/50 bg-[#FFAC30]/10 px-[16px] py-[14px]">
          <div className="text-[13px] text-[#FFAC30]">
            ${unitPrice.toFixed(2)} / {posts}{' '}
            {t('billing_x_addon_posts_label', 'posts')} ·{' '}
            {t('billing_x_addon_one_time', 'one-time')}
          </div>
          <div className="flex items-center gap-[10px] flex-wrap">
            <button
              type="button"
              className="w-[36px] h-[36px] rounded-[8px] border border-[#FFAC30]/40 text-[18px] bg-newBgColorInner/60 shrink-0"
              onClick={() => setQuantity((q) => Math.max(0, q - 1))}
              aria-label="Decrease X posts"
              disabled={loading}
            >
              −
            </button>
            <div className="min-w-[48px] text-center text-[16px] font-[600]">
              {quantity * posts}
            </div>
            <button
              type="button"
              className="w-[36px] h-[36px] rounded-[8px] border border-[#FFAC30]/40 text-[18px] bg-newBgColorInner/60 shrink-0"
              onClick={() => setQuantity((q) => Math.min(1000, q + 1))}
              aria-label="Increase X posts"
              disabled={loading}
            >
              +
            </button>
            <div className="ms-auto text-end">
              <div className="text-[16px] font-[700] text-newTextColor tabular-nums">
                ${chargeNow.toFixed(2)}
              </div>
              {quantity > 0 && (
                <div className="text-[12px] text-textItemBlur">
                  {t('billing_x_addon_after_buy', 'Then {{total}} posts / cycle', {
                    total: nextAllowance,
                  })}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={loading || quantity <= 0 || !hasSubscription}
            onClick={buy}
            className="h-[44px] w-full rounded-[8px] bg-btnPrimary text-white text-[14px] font-[600] flex items-center justify-center hover:bg-[#5023b8] transition-colors disabled:opacity-50 disabled:cursor-default"
          >
            {loading ? (
              <ReactLoading
                type="spin"
                color="currentColor"
                width={18}
                height={18}
              />
            ) : (
              t('billing_x_addon_buy_cta', 'Buy X credits')
            )}
          </button>
          {!hasSubscription && (
            <div className="text-[12px] text-textItemBlur">
              {t(
                'billing_x_addon_need_plan_short',
                'Requires an active plan'
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const BillingCycle: FC<{
  tier: string;
  canceled: boolean;
}> = (props) => {
  const { tier, canceled } = props;
  const t = useT();
  const { data: renewal } = useRenewal();
  const { data: images } = useCredits('ai_images');
  const { data: videos } = useCredits('ai_videos');
  const { data: clipping } = useCredits('clipping_minutes');
  const { data: xAddon } = useXAddon();

  const usage = [
    {
      label: t('billing_ai_images', 'AI images'),
      total: pricing[tier]?.image_generation_count,
      left: images?.credits,
    },
    {
      label: t('billing_ai_videos', 'AI videos'),
      total: pricing[tier]?.generate_videos,
      left: videos?.credits,
    },
    {
      label: t('billing_clipping_minutes', 'Clipping minutes'),
      total: pricing[tier]?.clipping_minutes,
      left: clipping?.credits,
    },
    ...(xAddon?.configured
      ? [
          {
            label: t('billing_x_posts', 'X posts'),
            total: xAddon.allowance || 0,
            left: xAddon.remaining,
          },
        ]
      : []),
  ].filter((p) => p.total);

  return (
    <div className="flex items-center gap-[16px] rounded-[12px] border border-newTableBorder bg-newBgColorInner shadow-previewShadow px-[24px] py-[20px] mobile:flex-col mobile:items-stretch mobile:p-[16px]">
      <div className="w-[48px] h-[48px] rounded-full bg-[#612bd3]/10 text-[#612bd3] flex items-center justify-center shrink-0 mobile:hidden">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </div>
      <div className="flex-1 flex flex-col gap-[4px]">
        <div className="text-[16px] font-[600]">
          {t('billing_cycle', 'Billing cycle')}
        </div>
        <div className="text-[14px] text-textItemBlur">
          {!canceled && !!renewal?.renewsAt && (
            <>
              {renewal.trialing
                ? t(
                    'billing_trial_ends_on',
                    'Your free trial ends and your first payment is charged on'
                  )
                : t('billing_renews_on', 'Your plan renews on')}{' '}
              <bdi className="font-[600] text-newTextColor">
                {fromUtc(renewal.renewsAt * 1000).format('D MMM, YYYY')}
              </bdi>
              {'. '}
            </>
          )}
          {t(
            'billing_x_credits_reset_cycle',
            'X (Twitter) credits reset every billing cycle.'
          )}
        </div>
      </div>
      <div className="flex gap-[8px] mobile:flex-col">
        {usage.map((p) => (
          <div
            key={p.label}
            className="flex flex-col gap-[2px] min-w-[120px] rounded-[8px] border border-newTableBorder px-[16px] py-[10px]"
          >
            <div className="text-[12px] text-textItemBlur">{p.label}</div>
            <div className="text-[16px] font-[600]">
              {typeof p.left === 'number' ? Math.max(p.left, 0) : '-'}
              <span className="text-[14px] font-[400] text-textItemBlur">
                {' / '}
                {p.total}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

type PlanAction = {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  variant: 'primary' | 'simple' | 'current' | 'danger';
};

const planButton = {
  primary: 'bg-btnPrimary text-white hover:bg-[#5023b8]',
  simple: 'bg-btnSimple text-btnText hover:opacity-80',
  current: 'bg-newBgLineColor text-textItemBlur',
  danger: 'bg-red-500 text-white hover:bg-red-600',
};

const PlanCard: FC<{
  name: string;
  price: number;
  yearly: boolean;
  current: boolean;
  action: PlanAction;
  loading: boolean;
  disabled: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  note?: React.ReactNode;
}> = (props) => {
  const {
    name,
    price,
    yearly,
    current,
    action,
    loading,
    disabled,
    expanded = false,
    onToggleExpand,
    note,
  } = props;
  const t = useT();
  const features = useBillingFeatures(name, { expanded });

  return (
    <div
      className={clsx(
        'relative flex flex-col gap-[20px] rounded-[12px] border p-[24px] mobile:p-[20px]',
        current
          ? 'border-transparent bg-gradient-to-b from-seventh to-btnPrimary text-white shadow-lg shadow-purple-500/25'
          : 'border-newTableBorder bg-newBgColorInner shadow-previewShadow'
      )}
    >
      {[
        'top-[10px] start-[10px]',
        'top-[10px] end-[10px]',
        'bottom-[10px] start-[10px]',
        'bottom-[10px] end-[10px]',
      ].map((position) => (
        <span
          key={position}
          className={clsx(
            'absolute w-[8px] h-[8px] rounded-full border pointer-events-none',
            position,
            current
              ? 'border-white/25 bg-white/10'
              : 'border-newTableBorder bg-newBgColor'
          )}
        />
      ))}
      <div className="flex items-center justify-between gap-[8px] min-h-[26px]">
        <div className="text-[18px] font-[600]">{capitalize(name)}</div>
        {current && (
          <div className="flex items-center gap-[6px] h-[26px] px-[10px] rounded-full bg-white/15 text-[12px] font-[600] uppercase whitespace-nowrap">
            <span className="w-[6px] h-[6px] rounded-full bg-[#32D583]" />
            {t('active', 'Active')}
          </div>
        )}
      </div>
      <div className="flex items-baseline gap-[6px]">
        <div className="text-[40px] leading-[48px] font-[600] tracking-tight">
          ${price}
        </div>
        <div
          className={clsx(
            'text-[14px]',
            current ? 'text-white/70' : 'text-textItemBlur'
          )}
        >
          {yearly
            ? t('billing_per_year', '/ year')
            : t('billing_per_month', '/ month')}
        </div>
      </div>
      <div className="relative flex flex-col mb-[8px]">
        <button
          type="button"
          onClick={action.onClick}
          disabled={disabled}
          className={clsx(
            'h-[44px] px-[16px] rounded-[8px] text-[15px] font-[600] flex items-center justify-center transition-all',
            current
              ? action.variant === 'current'
                ? 'bg-white/15 text-white'
                : 'bg-white text-btnPrimary hover:bg-white/90'
              : planButton[action.variant],
            disabled ? 'cursor-default' : 'cursor-pointer',
            disabled && action.variant !== 'current' && 'opacity-50'
          )}
        >
          {loading ? (
            <ReactLoading
              type="spin"
              color="currentColor"
              width={18}
              height={18}
            />
          ) : (
            action.label
          )}
        </button>
        {!!note && (
          <div
            className={clsx(
              'absolute top-full inset-x-0 h-[28px] flex items-center justify-center text-[12px]',
              current ? 'text-white/70' : 'text-textItemBlur'
            )}
          >
            {note}
          </div>
        )}
      </div>
      <div
        className={clsx(
          'h-[1px]',
          current ? 'bg-white/15' : 'bg-newTableBorder'
        )}
      />
      <div className="flex flex-col gap-[12px] text-[14px] leading-[20px] flex-1">
        {features.map((feature) => (
          <div
            key={feature.key}
            className={clsx(
              'flex gap-[10px]',
              current ? 'text-white' : 'text-newTextColor/90'
            )}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              className={clsx(
                'shrink-0',
                current ? 'text-white/75' : 'text-[#8b5cf6]'
              )}
            >
              <circle
                cx="10"
                cy="10"
                r="7.75"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="M7 10.25L9 12.25L13 8.25"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div>{feature.label}</div>
          </div>
        ))}
      </div>
      {!!onToggleExpand && (
        <button
          type="button"
          aria-label={
            expanded
              ? t('billing_collapse_features', 'Collapse features')
              : t('billing_expand_features', 'Expand features')
          }
          onClick={onToggleExpand}
          className={clsx(
            'mx-auto mt-auto flex h-[28px] w-[28px] items-center justify-center rounded-full transition-colors',
            current
              ? 'text-white/80 hover:bg-white/15'
              : 'text-textItemBlur hover:bg-newBgLineColor'
          )}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={clsx(
              'transition-transform',
              expanded && 'rotate-180'
            )}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}
    </div>
  );
};

const Accept: FC<{ resolve: (res: boolean) => void }> = ({ resolve }) => {
  const [loading, setLoading] = useState(false);
  const fetch = useFetch();
  const toaster = useToaster();

  const apply = useCallback(async () => {
    setLoading(true);
    await fetch('/billing/apply-discount', {
      method: 'POST',
    });

    resolve(true);
    toaster.show('50% discount applied successfully');
  }, []);

  return (
    <div>
      <div className="mb-[20px]">
        Would you accept 50% discount for 3 months instead? 🙏🏻
      </div>
      <div className="flex gap-[10px]">
        <Button loading={loading} onClick={apply}>
          Apply 50% discount for 3 months
        </Button>
        <Button onClick={() => resolve(false)} className="!bg-red-800">
          Cancel my subscription
        </Button>
      </div>
    </div>
  );
};
const Info: FC<{
  proceed: (feedback: string) => void;
}> = (props) => {
  const [feedback, setFeedback] = useState('');
  const modal = useModals();
  const events = useFireEvents();
  const cancel = useCallback(() => {
    props.proceed(feedback);
    events('cancel_subscription');
    modal.closeAll();
  }, [modal, feedback]);

  const t = useT();

  return (
    <div className="relative flex gap-[20px] flex-col flex-1 rounded-[4px]">
      <div>
        {t(
          'would_you_mind_shortly_tell_us_what_we_could_have_done_better',
          'Would you mind shortly tell us what we could have done better?'
        )}
      </div>
      <div>
        <Textarea
          className="bg-newBgColorInner"
          label={'Feedback'}
          name="feedback"
          disableForm={true}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
        />
      </div>
      <div>
        <Button disabled={feedback.length < 20} onClick={cancel}>
          {feedback.length < 20
            ? t('please_add_at_least', 'Please add at least 20 chars')
            : t('cancel_subscription', 'Cancel Subscription')}
        </Button>
      </div>
    </div>
  );
};
export const MainBillingComponent: FC<{
  sub?: SubscriptionWithPlatform;
}> = (props) => {
  const { sub } = props;
  const { isGeneral } = useVariables();
  const { mutate } = useSWRConfig();
  const fetch = useFetch();
  const toast = useToaster();
  const paymentAction = usePaymentAction();
  const user = useUser();
  const dub = useDubClickId();
  const [fbc] = useCookie('_fbc', '');
  const [fbp] = useCookie('_fbp', '');
  const modal = useModals();
  const router = useRouter();
  const utm = useUtmUrl();
  const track = useTrack();
  const t = useT();
  const queryParams = useSearchParams();
  const [finishTrial, setFinishTrial] = useState(
    !!queryParams.get('finishTrial')
  );

  const finishTrialNow = useCallback(async () => {
    if (
      await deleteDialog(
        t(
          'finish_trial_confirmation',
          "Ending the trial charges your plan's first payment today instead of at the end of the trial. Nothing extra is added. Continue?"
        ),
        t('finish_trial_charge_me_now', 'End trial and pay now'),
        t('trial', 'Trial')
      )
    ) {
      setFinishTrial(true);
    }
  }, []);

  const [subscription, setSubscription] = useState<
    SubscriptionWithPlatform | undefined
  >(sub);
  const [loading, setLoading] = useState<boolean>(false);
  // which button started the request, so only that one shows a spinner
  const [clicked, setClicked] = useState('');
  const [period, setPeriod] = useState<'MONTHLY' | 'YEARLY'>(
    subscription?.period || 'MONTHLY'
  );
  const [monthlyOrYearly, setMonthlyOrYearly] = useState<'on' | 'off'>(
    period === 'MONTHLY' ? 'off' : 'on'
  );
  const [featuresExpanded, setFeaturesExpanded] = useState(false);
  const [initialChannels, setInitialChannels] = useState(
    sub?.totalChannels || 1
  );
  const { data: xAddon } = useXAddon();
  useEffect(() => {
    if (initialChannels !== sub?.totalChannels) {
      setInitialChannels(sub?.totalChannels || 1);
    }
    if (period !== sub?.period) {
      setPeriod(sub?.period || 'MONTHLY');
      setMonthlyOrYearly(
        (sub?.period || 'MONTHLY') === 'MONTHLY' ? 'off' : 'on'
      );
    }
    setSubscription(sub);
  }, [sub]);
  const loadCredits = useLoadCredits();
  // credits follow the plan stored by the Stripe webhook: wait for it, then
  // show the new plan's totals and credits together
  const showConfirmedPlan = useCallback(
    async (billing: string, period: string, attempt = 0) => {
      try {
        const current = await (await fetch('/user/subscription')).json();
        if (
          current?.subscription?.subscriptionTier !== billing ||
          current?.subscription?.period !== period
        ) {
          if (attempt < 9) {
            await timer(1000);
            return showConfirmedPlan(billing, period, attempt + 1);
          }
          return;
        }
        const credits = await Promise.all(creditTypes.map(loadCredits));
        creditTypes.forEach((type, index) =>
          mutate(`/copilot/credits?type=${type}`, credits[index], {
            revalidate: false,
          })
        );
        mutate('/user/subscription', current, { revalidate: false });
      } catch (err) {}
    },
    []
  );
  const updatePayment = useCallback(async () => {
    const { portal } = await (await fetch('/billing/portal')).json();
    window.location.href = portal;
  }, []);
  const currentPackage = useMemo(() => {
    if (!subscription) {
      return 'FREE';
    }
    if (period === 'YEARLY' && monthlyOrYearly === 'off') {
      return '';
    }
    if (period === 'MONTHLY' && monthlyOrYearly === 'on') {
      return '';
    }
    return subscription?.subscriptionTier;
  }, [subscription, initialChannels, monthlyOrYearly, period]);
  const moveToCheckout = useCallback(
    (billing: 'STANDARD' | 'PRO' | 'FREE', reactivate = false) =>
      async () => {
        if (reactivate) {
          setLoading(true);
          const { cancel_at } = await (
            await fetch('/billing/cancel', {
              method: 'POST',
              body: JSON.stringify({
                feedback: '',
              }),
              headers: {
                'Content-Type': 'application/json',
              },
            })
          ).json();
          setSubscription((subs) => ({
            ...subs!,
            cancelAt: cancel_at,
          }));

          toast.show(
            cancel_at
              ? 'Your subscription was already active, so it is now set to cancel. Click Reactivate subscription again to keep it.'
              : 'Subscription reactivated successfully'
          );
          setLoading(false);
          return;
        }

        const messages = [];
        if (
          !pricing[billing].team_members &&
          pricing[subscription?.subscriptionTier!]?.team_members
        ) {
          let hasMembers = true;
          try {
            const team = await (await fetch('/settings/team')).json();
            hasMembers =
              !Array.isArray(team?.users) ||
              team.users.some(
                (member: { user: { id: string } }) =>
                  member.user.id !== user?.id
              );
          } catch (err: any) {
            // keep the warning when the team cannot be loaded
          }
          if (hasMembers) {
            messages.push(
              `Your team members will be disabled and lose access to your organization until you upgrade to a plan that includes team members again`
            );
          }
        }
        if (billing === 'FREE') {
          if (
            subscription?.cancelAt ||
            (await deleteDialog(
              `Are you sure you want to cancel your subscription?
              ${messages.join(', ')}`,
              'Yes, cancel',
              'Cancel Subscription',
              'No, keep it'
            ))
          ) {
            const checkDiscount = await (
              await fetch('/billing/check-discount')
            ).json();
            if (checkDiscount.offerCoupon) {
              const info = await new Promise((res) => {
                modal.openModal({
                  title: 'Before you cancel',
                  withCloseButton: true,
                  classNames: {
                    modal: 'bg-transparent text-textColor',
                  },
                  children: <Accept resolve={res} />,
                });
              });

              modal.closeAll();

              if (info) {
                return;
              }
            }

            const info = await new Promise((res) => {
              modal.openModal({
                title: t(
                  'we_are_sorry_to_see_you_go',
                  'We are sorry to see you go :('
                ),
                withCloseButton: true,
                classNames: {
                  modal: 'bg-transparent text-textColor',
                },
                children: <Info proceed={(e) => res(e)} />,
              });
            });

            setLoading(true);
            const { cancel_at } = await (
              await fetch('/billing/cancel', {
                method: 'POST',
                body: JSON.stringify({
                  feedback: info,
                }),
                headers: {
                  'Content-Type': 'application/json',
                },
              })
            ).json();
            setSubscription((subs) => ({
              ...subs!,
              cancelAt: cancel_at,
            }));
            toast.show(
              cancel_at
                ? 'Subscription set to canceled successfully'
                : 'Your subscription was already set to cancel, so it has been reactivated. Click Cancel subscription again to cancel it.'
            );
            setLoading(false);
          }
          return;
        }
        if (
          messages.length &&
          !(await deleteDialog(messages.join(', '), 'Yes, continue'))
        ) {
          return;
        }
        // After plan is chosen: offer X posts add-on before card confirm.
        let buyXQuantity = 0;
        if (xAddon?.configured) {
          const picked = await new Promise<number | null>((resolve) => {
            modal.openModal({
              title:
                (xAddon.units ?? 0) <= 0
                  ? t('billing_x_addon_continue_title', 'X is not included')
                  : t('billing_x_addon_buy_title', 'Add X posts'),
              withCloseButton: true,
              onClose: () => resolve(null),
              classNames: {
                modal: 'bg-transparent text-textColor',
              },
              children: (
                <XAddonBuyStep
                  data={xAddon}
                  onContinue={(qty) => {
                    modal.closeAll();
                    resolve(qty);
                  }}
                  onCancel={() => {
                    modal.closeAll();
                    resolve(null);
                  }}
                />
              ),
            });
          });
          if (picked === null) {
            return;
          }
          buyXQuantity = picked;
        }
        // Confirm before charging an existing subscriber (Dodo/Stripe plan
        // change bills immediately). Disable at build time with
        // NEXT_PUBLIC_BILLING_CONFIRM_PLAN_CHANGE=false.
        const confirmPlanChange =
          process.env.NEXT_PUBLIC_BILLING_CONFIRM_PLAN_CHANGE !== 'false';
        if (confirmPlanChange && subscription) {
          const periodLabel =
            monthlyOrYearly === 'on' ? 'YEARLY' : 'MONTHLY';
          let payToday = '';
          try {
            const prorate = await (
              await fetch('/billing/prorate', {
                method: 'POST',
                body: JSON.stringify({
                  period: periodLabel,
                  billing,
                }),
              })
            ).json();
            if (typeof prorate?.price === 'number') {
              payToday = ` Pay Today: $${Math.max(prorate.price, 0).toFixed(2)}.`;
            }
          } catch {
            // still confirm even if preview fails
          }
          if (
            !(await deleteDialog(
              t(
                'billing_confirm_plan_change',
                'This will charge your card today for the plan change.{{payToday}} Continue?',
                { payToday }
              ),
              t('billing_confirm_yes', 'Yes, continue'),
              t('billing_confirm_title', 'Confirm plan change')
            ))
          ) {
            return;
          }
        }
        setLoading(true);
        // X packs: quantity > 0 is included in checkout; 0 means omit the add-on.
        const { url, portal, blocked, requiresAction, clientSecret } = await (
          await fetch('/billing/subscribe', {
            method: 'POST',
            body: JSON.stringify({
              period: monthlyOrYearly === 'on' ? 'YEARLY' : 'MONTHLY',
              utm,
              billing,
              // Only send when buying more; omit to keep existing Dodo qty.
              ...(xAddon?.configured && buyXQuantity > 0
                ? {
                    xAddonQuantity: (xAddon.units || 0) + buyXQuantity,
                  }
                : {}),
              ...(dub ? { dub } : {}),
              ...(fbc ? { fbc } : {}),
              ...(fbp ? { fbp } : {}),
            }),
          })
        ).json();
        if (blocked) {
          setLoading(false);
          await deleteDialog(
            t(
              'billing_other_account_subscribed',
              'Another account with this email already has an active subscription. Please log off and sign in to that account to manage your subscription.'
            ),
            t('ok', 'OK'),
            t('already_subscribed', 'Already subscribed')
          );
          return;
        }
        if (url) {
          const checkoutValue =
            pricing[billing][
              monthlyOrYearly === 'on' ? 'year_price' : 'month_price'
            ];
          await track(TrackEnum.InitiateCheckout, {
            value: checkoutValue,
            currency: 'USD',
          });
          gtagSendEvent(url, { value: checkoutValue, currency: 'USD' });
          return;
        }
        if (portal) {
          if (
            await deleteDialog(
              'We could not charge your credit card, please update your payment method',
              'Update',
              'Payment Method Required'
            )
          ) {
            window.open(portal);
          }
        } else {
          if (requiresAction) {
            const { error } = await paymentAction(clientSecret);
            if (error) {
              toast.show(error, 'warning');
              setLoading(false);
              return;
            }
          }
          setPeriod(monthlyOrYearly === 'on' ? 'YEARLY' : 'MONTHLY');
          setSubscription((subs) => ({
            ...subs!,
            subscriptionTier: billing,
            cancelAt: null,
          }));
          mutate(
            '/user/self',
            {
              ...user,
              tier: billing,
            },
            {
              revalidate: false,
            }
          );
          mutate('/billing/invoices');
          mutate('/billing/renewal');
          showConfirmedPlan(
            billing,
            monthlyOrYearly === 'on' ? 'YEARLY' : 'MONTHLY'
          );
          toast.show('Subscription updated successfully');
        }
        setLoading(false);
      },
    [
      monthlyOrYearly,
      subscription,
      user,
      utm,
      paymentAction,
      xAddon,
      t,
      modal,
    ]
  );

  if (user?.isLifetime) {
    router.replace('/');
    return null;
  }
  if (subscription?.platform && subscription.platform !== 'web') {
    return (
      <div className="flex flex-col gap-[16px]">
        <div className="text-[20px]">{t('plans', 'Plans')}</div>
        <div className="flex flex-col items-center gap-[8px] rounded-[8px] bg-newBgColorInner p-[24px] text-center">
          <div className="text-[18px]">
            {t('subscription_managed_by', 'Your subscription is managed by')}{' '}
            <span className="capitalize">{subscription.provider}</span>
          </div>
          <div className="text-[14px] opacity-70">
            {t(
              'subscription_manage_on_platform',
              'Please go to {{platform}} to manage it',
              { platform: subscription.platform }
            )}
          </div>
        </div>
        <FAQComponent />
        <div className="flex justify-center mt-[20px]">
          <LogoutComponent />
        </div>
      </div>
    );
  }
  const yearly = monthlyOrYearly === 'on';
  const tiers = Object.keys(pricing);
  const currentTier = subscription?.subscriptionTier || 'FREE';
  // Include Free so users can see the current plan and its limits.
  const plans = tiers;

  const planAction = (name: string): PlanAction => {
    if (currentPackage === name && subscription?.cancelAt) {
      return {
        label: t('reactivate_subscription', 'Reactivate subscription'),
        onClick: moveToCheckout('FREE', true),
        variant: 'primary',
      };
    }
    if (currentPackage === name) {
      return {
        label: t('billing_current_plan', 'Current Plan'),
        disabled: true,
        variant: 'current',
      };
    }
    if (name === 'FREE') {
      return {
        label: subscription?.cancelAt
          ? t('billing_downgrade_on', 'Downgrade on {{date}}', {
              date: fromUtc(subscription.cancelAt).format('D MMM, YYYY'),
            })
          : t('cancel_subscription_1', 'Cancel subscription'),
        onClick: moveToCheckout('FREE'),
        disabled: !!subscription?.cancelAt,
        variant: 'danger',
      };
    }
    const direction = tiers.indexOf(name) - tiers.indexOf(currentTier);
    return {
      label: !subscription
        ? user?.tier?.current === 'FREE' && user.allowTrial
          ? t('start_7_days_free_trial', 'Start 7 days free trial')
          : t('billing_purchase', 'Purchase')
        : direction > 0
        ? t('billing_upgrade', 'Upgrade')
        : direction < 0
        ? t('billing_downgrade', 'Downgrade')
        : yearly
        ? t('billing_switch_to_yearly', 'Switch to yearly')
        : t('billing_switch_to_monthly', 'Switch to monthly'),
      onClick: moveToCheckout(name as 'STANDARD' | 'PRO'),
      variant: !!subscription && direction < 0 ? 'simple' : 'primary',
    };
  };

  return (
    <div className="flex flex-col gap-[24px]">
      {finishTrial && (
        <FinishTrial
          close={() => {
            setFinishTrial(false);
            mutate('/user/self');
            mutate('/billing/invoices');
            mutate('/billing/renewal');
          }}
        />
      )}
      <div className="flex items-center gap-[16px] mobile:flex-col mobile:items-stretch">
        <div className="flex-1 flex flex-col gap-[4px]">
          <div className="text-[20px] font-[600]">
            {t('billing_and_subscription', 'Billing & Subscription')}
          </div>
          <div className="text-[14px] text-textItemBlur">
            {t(
              'billing_and_subscription_description',
              'Keep track of your subscription, update your payment method and download your invoices'
            )}
          </div>
        </div>
        <div className="flex p-[4px] border border-newTableBorder rounded-[8px] text-[14px] font-[500] select-none">
          <div
            onClick={() => setMonthlyOrYearly('off')}
            className={clsx(
              'h-[34px] px-[16px] rounded-[6px] flex items-center justify-center mobile:flex-1',
              !yearly ? 'bg-boxFocused text-textItemFocused' : 'cursor-pointer'
            )}
          >
            {t('billing_monthly', 'Monthly')}
          </div>
          <div
            onClick={() => setMonthlyOrYearly('on')}
            className={clsx(
              'h-[34px] px-[16px] rounded-[6px] flex items-center justify-center gap-[8px] mobile:flex-1',
              yearly ? 'bg-boxFocused text-textItemFocused' : 'cursor-pointer'
            )}
          >
            {t('billing_yearly', 'Yearly')}
            <div className="bg-[#AA0FA4] text-white text-[12px] px-[6px] rounded-[4px]">
              {t('billing_20_percent_off', '20% Off')}
            </div>
          </div>
        </div>
      </div>
      {subscription?.cancelAt && isGeneral && (
        <div className="flex items-center gap-[12px] rounded-[12px] border border-[#FFAC30]/30 bg-[#FFAC30]/10 px-[16px] py-[12px] text-[14px]">
          <div className="w-[8px] h-[8px] rounded-full bg-[#FFAC30] shrink-0" />
          <div>
            {t(
              'your_subscription_will_be_canceled_at',
              'Your subscription will be canceled at'
            )}{' '}
            <bdi className="font-[600]">
              {fromUtc(subscription.cancelAt).format('D MMM, YYYY')}
            </bdi>
            {'. '}
            {t(
              'you_will_never_be_charged_again',
              'You will never be charged again'
            )}
          </div>
        </div>
      )}
      <div
        className={clsx(
          'grid gap-[16px] tablet:grid-cols-2 mobile:!grid-cols-1',
          plans.length > 5
            ? 'grid-cols-6'
            : plans.length > 4
            ? 'grid-cols-5'
            : 'grid-cols-4'
        )}
      >
        {plans.map((name) => {
          const action = planAction(name);
          return (
            <PlanCard
              key={name}
              name={name}
              price={
                yearly ? pricing[name].year_price : pricing[name].month_price
              }
              yearly={yearly}
              current={currentPackage === name}
              expanded={featuresExpanded}
              onToggleExpand={() => setFeaturesExpanded((v) => !v)}
              action={{
                ...action,
                onClick: () => {
                  setClicked(name);
                  action.onClick?.();
                },
              }}
              loading={loading && clicked === name}
              disabled={!!action.disabled || loading}
              note={
                !!subscription &&
                currentPackage !== name &&
                name !== 'FREE' && (
                  <Prorate
                    period={yearly ? 'YEARLY' : 'MONTHLY'}
                    pack={name as 'STANDARD' | 'PRO'}
                  />
                )
              }
            />
          );
        })}
      </div>
      {xAddon?.configured && (
        <XAddonStandaloneCard
          data={xAddon}
          hasSubscription={!!subscription?.id}
        />
      )}
      {!!subscription?.id && (
        <BillingCycle
          tier={sub?.subscriptionTier || subscription.subscriptionTier}
          canceled={!!subscription.cancelAt}
        />
      )}
      {!!subscription?.id && (
        <div className="flex items-center gap-[16px] rounded-[12px] border border-newTableBorder bg-newBgColorInner shadow-previewShadow px-[24px] py-[20px] mobile:flex-col mobile:items-stretch mobile:p-[16px]">
          <div className="w-[48px] h-[48px] rounded-full bg-[#612bd3]/10 text-[#612bd3] flex items-center justify-center shrink-0 mobile:hidden">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <path d="M2 10h20M6 15h4" />
            </svg>
          </div>
          <div className="flex-1 flex flex-col gap-[4px]">
            <div className="text-[16px] font-[600]">
              {t('billing_payment_method', 'Payment method')}
            </div>
            <div className="text-[14px] text-textItemBlur">
              {t(
                'billing_payment_method_description',
                'Update your card, billing address and tax details in the secure billing portal'
              )}
            </div>
          </div>
          <div className="flex items-center gap-[8px] mobile:flex-col-reverse mobile:items-stretch">
            {isGeneral && !subscription?.cancelAt && (
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setClicked('CANCEL');
                  moveToCheckout('FREE')();
                }}
                className="h-[44px] px-[16px] rounded-[8px] border border-red-500/40 text-red-500 text-[14px] font-[500] flex items-center justify-center hover:bg-red-500/10 transition-colors disabled:opacity-50"
              >
                {loading && clicked === 'CANCEL' ? (
                  <ReactLoading
                    type="spin"
                    color="currentColor"
                    width={18}
                    height={18}
                  />
                ) : (
                  t('cancel_subscription_1', 'Cancel subscription')
                )}
              </button>
            )}
            <button
              type="button"
              onClick={updatePayment}
              className="h-[44px] px-[16px] rounded-[8px] bg-btnSimple text-btnText text-[14px] font-[500] hover:opacity-80 transition-opacity"
            >
              {t('billing_update_payment_method', 'Update payment method')}
            </button>
            {user?.isTrailing && (
              <button
                type="button"
                onClick={finishTrialNow}
                className="h-[44px] px-[16px] rounded-[8px] bg-btnSimple text-btnText text-[14px] font-[500] hover:opacity-80 transition-opacity"
              >
                {t('finish_trial', 'Finish trial')}
              </button>
            )}
          </div>
        </div>
      )}
      {!!subscription?.id && <BillingHistory />}
      <FAQComponent />
      <div className="flex justify-center mt-[20px]">
        <LogoutComponent />
      </div>
    </div>
  );
};
