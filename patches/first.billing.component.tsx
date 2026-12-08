'use client';

import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { loadStripe, Stripe } from '@stripe/stripe-js';
import { OrganizationSelector } from '@gitroom/frontend/components/layout/organization.selector';
import { LanguageComponent } from '@gitroom/frontend/components/layout/language.component';
import { AttachToFeedbackIcon } from '@gitroom/frontend/components/new-layout/sentry.feedback.component';
import NotificationComponent from '@gitroom/frontend/components/notifications/notification.component';
import dynamic from 'next/dynamic';
import { LogoTextComponent } from '@gitroom/frontend/components/ui/logo-text.component';
import { pricing } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { capitalize } from 'lodash';
import clsx from 'clsx';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { CheckIconComponent } from '@gitroom/frontend/components/ui/check.icon.component';
import {
  FAQComponent,
  FAQSection,
} from '@gitroom/frontend/components/billing/faq.component';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useDubClickId } from '@gitroom/frontend/components/layout/dubAnalytics';
import { gtagSendEvent } from '@gitroom/frontend/components/layout/gtm.component';
import SafeImage from '@gitroom/react/helpers/safe.image';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import useCookie from 'react-use-cookie';
import { LogoutComponent } from '@gitroom/frontend/components/layout/logout.component';
import { DeveloperIconComponent } from '@gitroom/frontend/components/developer/developer.icon.component';
import { InvoicesComponent } from '@gitroom/frontend/components/layout/invoices.component';

const ModeComponent = dynamic(
  () => import('@gitroom/frontend/components/layout/mode.component'),
  {
    ssr: false,
  }
);

const EmbeddedBilling = dynamic(
  () =>
    import('@gitroom/frontend/components/billing/embedded.billing').then(
      (mod) => mod.EmbeddedBilling
    ),
  {
    ssr: false,
  }
);

export const FirstBillingComponent = () => {
  const { stripeClient } = useVariables();
  // Dodo (or any non-Stripe web processor): no publishable key → hosted checkout redirect.
  const useHostedCheckout = !stripeClient;
  const user = useUser();
  const dub = useDubClickId();
  const [stripe, setStripe] = useState<null | Promise<Stripe>>(null);
  const [stripeFailed, setStripeFailed] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [tier, setTier] = useState('STANDARD');
  const [period, setPeriod] = useState('MONTHLY');
  const [featuresExpanded, setFeaturesExpanded] = useState(false);
  // Optional X add-on units (0 = skip). Each unit = X_ADDON_POSTS_PER_UNIT posts/period.
  const [xAddonQuantity, setXAddonQuantity] = useState(0);
  const fetch = useFetch();
  const { data: xAddonStatus } = useSWR<{
    configured?: boolean;
    postsPerUnit?: number;
    unitPrice?: number;
  }>(
    '/billing/x-addon',
    async () => {
      const response = await fetch('/billing/x-addon');
      if (!response.ok) {
        return { configured: false, postsPerUnit: 20, unitPrice: 8 };
      }
      return response.json();
    },
    { revalidateOnFocus: false }
  );
  const xPostsPerUnit = xAddonStatus?.postsPerUnit || 20;
  const xUnitPrice = Number(xAddonStatus?.unitPrice) || 8;
  const xAddonTotal = xAddonQuantity * xUnitPrice;
  const { mutate } = useSWRConfig();
  const modals = useModals();
  const t = useT();
  const [datafast_visitor_id] = useCookie('datafast_visitor_id', '');
  const [datafast_session_id] = useCookie('datafast_session_id', '');
  const [fbc] = useCookie('_fbc', '');
  const [fbp] = useCookie('_fbp', '');

  useEffect(() => {
    if (useHostedCheckout) {
      return;
    }
    const stripePromise = loadStripe(stripeClient);
    stripePromise.catch(() => setStripeFailed(true));
    setStripe(stripePromise);
  }, [useHostedCheckout, stripeClient]);

  const checkoutBody = useCallback(
    () => ({
      billing: tier,
      period: period,
      xAddonQuantity,
      ...(datafast_visitor_id && datafast_session_id
        ? { datafast_visitor_id, datafast_session_id }
        : {}),
      ...(dub ? { dub } : {}),
      ...(fbc ? { fbc } : {}),
      ...(fbp ? { fbp } : {}),
    }),
    [
      tier,
      period,
      xAddonQuantity,
      datafast_visitor_id,
      datafast_session_id,
      dub,
      fbc,
      fbp,
    ]
  );

  const loadCheckout = useCallback(async () => {
    // Stripe embedded needs /billing/embedded; Dodo hosted checkout uses /billing/subscribe.
    const path = useHostedCheckout ? '/billing/subscribe' : '/billing/embedded';
    return (
      await fetch(path, {
        method: 'POST',
        body: JSON.stringify(checkoutBody()),
      })
    ).json();
  }, [useHostedCheckout, checkoutBody, fetch]);

  const startHostedCheckout = useCallback(async () => {
    if (
      xAddonStatus?.configured &&
      xAddonQuantity <= 0 &&
      !(await deleteDialog(
        t(
          'billing_x_addon_continue_without',
          'X (Twitter) posting is not included in your plan. Without the add-on you cannot connect or post to X. Continue anyway?'
        ),
        t('billing_x_addon_continue_yes', 'Proceed without X'),
        t('billing_x_addon_continue_title', 'X is not included'),
        t('billing_x_addon_continue_no', 'Cancel')
      ))
    ) {
      return;
    }
    setCheckoutLoading(true);
    try {
      const result = await (
        await fetch('/billing/subscribe', {
          method: 'POST',
          body: JSON.stringify(checkoutBody()),
        })
      ).json();
      if (result?.blocked) {
        mutate('/user/self');
        return;
      }
      if (result?.url) {
        gtagSendEvent(result.url);
        return;
      }
      setStripeFailed(true);
    } finally {
      setCheckoutLoading(false);
    }
  }, [
    checkoutBody,
    fetch,
    mutate,
    t,
    xAddonQuantity,
    xAddonStatus?.configured,
  ]);

  const showYouTube = () => {
    modals.openModal({
      title: 'Grow Fast With Supertype (Play the video)',
      children: (
        <iframe
          className="h-full aspect-video min-w-[800px]"
          src="https://www.youtube.com/embed/BdsCVvEYgHU?si=vvhaZJ8I5oXXvVJS?autoplay=1"
          title="Supertype Tutorial"
          allow="autoplay"
          allowFullScreen
        />
      ),
    });
  };

  const { data, isLoading } = useSWR(
    useHostedCheckout ? null : `/billing-${tier}-${period}`,
    loadCheckout,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateIfStale: false,
      refreshWhenOffline: false,
      refreshWhenHidden: false,
    }
  );

  useEffect(() => {
    if (data?.blocked) {
      mutate('/user/self');
    }
  }, [data?.blocked, mutate]);

  const price = useMemo(
    () => Object.entries(pricing).filter(([key, value]) => key !== 'FREE'),
    []
  );

  const JoinOver = () => {
    return (
      <>
        <div className="text-[46px] font-[600] leading-[110%] tablet:text-[36px] mobile:!text-[30px] whitespace-pre-line text-balance">
          {t('billing_join_over', 'Join Over')}{' '}
          <span className="text-[#FC69FF]">
            {t('billing_entrepreneurs_count', '20,000+ Entrepreneurs')}
          </span>{' '}
          {t('billing_who_use', 'who use')}{' '}
          {t(
            'billing_postiz_grow_social',
            'Supertype To Grow Their Social Presence'
          )}
        </div>

        <div className="flex" onClick={showYouTube}>
          <div className="tablet:mb-[32px] cursor-pointer mt-[32px] flex gap-[10px] items-center underline hover:font-[700]">
            <div>
              <SafeImage
                className="text-[12px]"
                src="/icons/platforms/youtube.svg"
                width={22.5}
                height={16}
                alt="YouTube"
              />
            </div>
            <div>See the power of Supertype (click here)</div>
          </div>
        </div>

        {!!user?.allowTrial && (
          <div className="flex mt-[32px] mb-[10px] gap-[15px] tablet:mt-[32px] tablet:mb-[32px] text-[16px] font-[500] mobile:flex-col">
            <div className="flex gap-[8px]">
              <div>
                <CheckIconComponent />
              </div>
              <div>{t('billing_no_risk_trial', '100% No-Risk Free Trial')}</div>
            </div>
            <div className="flex-1 flex gap-[8px] justify-center mobile:justify-start">
              <div>
                <CheckIconComponent />
              </div>
              <div>
                {t(
                  'billing_pay_nothing_7_days',
                  'Pay NOTHING for the first 7-days'
                )}
              </div>
            </div>
            <div className="flex gap-[8px]">
              <div>
                <CheckIconComponent />
              </div>
              <div>
                {t('billing_cancel_anytime', 'Cancel anytime, from settings')}
              </div>
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="blurMe flex flex-1 flex-col bg-newBgColorInner pb-[60px] mobile:pb-[100px]">
      <div className="h-[92px] px-[80px] tablet:px-[32px] mobile:!px-[16px] py-[20px] flex border-b border-newColColor">
        <div className="flex-1 flex items-center text-textColor">
          <LogoTextComponent />
        </div>
        <div className="flex items-center">
          <div className="flex gap-[20px] text-textItemBlur">
            <OrganizationSelector />
            <InvoicesComponent />
            <div className="hover:text-newTextColor">
              <ModeComponent />
            </div>
            <div className="w-[1px] h-[20px] bg-blockSeparator" />
            <LanguageComponent />
            <div className="w-[1px] h-[20px] bg-blockSeparator" />
            <AttachToFeedbackIcon />
            <DeveloperIconComponent />
            {/*<NotificationComponent />*/}
            <div className="hover:text-newTextColor">
              {user?.tier.current === 'FREE' && (
                <LogoutComponent isIcon={true} />
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="flex px-[80px] tablet:px-[32px] mobile:!px-[16px] flex-1 flex-row tablet:flex-none tablet:flex-col-reverse">
        <div className="flex-1 py-[40px] tablet:pt-[80px] flex flex-col pe-[40px] tablet:pe-0">
          <div className="block tablet:hidden">
            <JoinOver />
          </div>
          {data?.blocked ? (
            <div className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]">
              {t(
                'billing_other_account_subscribed',
                'Another account with this email already has an active subscription. Please log off and sign in to that account to manage your subscription.'
              )}
            </div>
          ) : useHostedCheckout ? (
            <div className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor flex flex-col gap-[16px]">
              <div className="text-[18px] font-[600]">
                {t('billing_continue_dodo', 'Continue to secure checkout')}
              </div>
              <div className="text-[14px] text-textItemBlur">
                {t(
                  'billing_dodo_redirect_hint',
                  'You will be redirected to complete payment for the selected plan.'
                )}
              </div>
              <div className="flex flex-col gap-[10px] p-[16px] rounded-[12px] bg-newBgColorInner/60">
                <div className="flex flex-col gap-[2px]">
                  <div className="text-[15px] font-[600]">
                    {t('billing_x_addon_title', 'X (Twitter) posts')}
                  </div>
                  <div className="text-[13px] text-textItemBlur">
                    ${xUnitPrice.toFixed(2)} / {xPostsPerUnit}{' '}
                    {t('billing_x_addon_posts_label', 'posts')} ·{' '}
                    {t('billing_x_addon_one_time', 'one-time')}
                  </div>
                </div>
                <div className="flex items-center gap-[10px]">
                  <button
                    type="button"
                    className="w-[36px] h-[36px] rounded-[8px] border border-newColColor text-[18px] shrink-0"
                    onClick={() =>
                      setXAddonQuantity((q) => Math.max(0, q - 1))
                    }
                    aria-label="Decrease X posts"
                  >
                    −
                  </button>
                  <div className="min-w-[48px] text-center text-[16px] font-[600]">
                    {xAddonQuantity * xPostsPerUnit}
                  </div>
                  <button
                    type="button"
                    className="w-[36px] h-[36px] rounded-[8px] border border-newColColor text-[18px] shrink-0"
                    onClick={() =>
                      setXAddonQuantity((q) => Math.min(1000, q + 1))
                    }
                    aria-label="Increase X posts"
                  >
                    +
                  </button>
                  <div className="ms-auto text-[16px] font-[700] tabular-nums">
                    ${xAddonTotal.toFixed(2)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={checkoutLoading}
                onClick={startHostedCheckout}
                className="h-[52px] rounded-[10px] bg-boxFocused text-textItemFocused font-[600] disabled:opacity-60"
              >
                {checkoutLoading
                  ? t('loading', 'Loading...')
                  : t('billing_pay_continue', 'Continue to payment')}
              </button>
            </div>
          ) : stripeFailed ? (
            <div className="mt-[24px] p-[24px] rounded-[20px] border-[1.5px] border-newColColor text-[16px] font-[500]">
              {t(
                'billing_stripe_load_failed',
                'The payment form could not be loaded. Please disable ad blockers or privacy extensions for this page and reload.'
              )}
            </div>
          ) : !isLoading && data && stripe ? (
            <EmbeddedBilling
              stripe={stripe}
              secret={data.client_secret}
              showCoupon={period === 'MONTHLY'}
              autoApplyCoupon={data.auto_apply_coupon}
            />
          ) : (
            <LoadingComponent />
          )}
        </div>
        <div className="flex flex-col ps-[40px] tablet:!ps-[0] border-l border-newColColor py-[40px] mobile:!pt-[24px] tablet:border-none tablet:pb-0">
          <div className="top-[20px] sticky">
            <div className="hidden tablet:block">
              <JoinOver />
            </div>
            <div className="flex mb-[24px] mobile:flex-col">
              <div className="flex-1 text-[24px] font-[700]">
                {t('billing_choose_plan', 'Choose a Plan')}
              </div>
              <div className="h-[44px] px-[6px] mobile:px-0 flex items-center justify-center mobile:justify-start gap-[12px] border border-newColColor rounded-[12px] select-none">
                <div
                  className={clsx(
                    'h-[32px] mobile:flex-1 rounded-[6px] text-[16px] px-[12px] flex justify-center items-center',
                    period === 'MONTHLY'
                      ? 'bg-boxFocused text-textItemFocused'
                      : 'cursor-pointer'
                  )}
                  onClick={() => setPeriod('MONTHLY')}
                >
                  {t('billing_monthly', 'Monthly')}
                </div>
                <div
                  className={clsx(
                    'gap-[10px] h-[32px] mobile:flex-1 rounded-[6px] text-[16px] px-[12px] flex justify-center items-center',
                    period === 'YEARLY'
                      ? 'bg-boxFocused text-textItemFocused'
                      : 'cursor-pointer'
                  )}
                  onClick={() => setPeriod('YEARLY')}
                >
                  <div>{t('billing_yearly', 'Yearly')}</div>
                  <div className="bg-[#AA0FA4] text-[white] px-[8px] rounded-[4px] mobile:hidden">
                    {t('billing_20_percent_off', '20% Off')}
                  </div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-[8px] mobile:!grid-cols-2 tablet:grid-cols-4">
              {price.map(
                ([key, value]) => (
                  <div
                    onClick={() => setTier(key)}
                    key={key}
                    className={clsx(
                      'cursor-pointer select-none w-[266px] h-[138px] tablet:w-full tablet:h-[124px] p-[24px] tablet:p-[15px] rounded-[20px] flex flex-col',
                      key === tier
                        ? 'border-[1.5px] border-[#618DFF]'
                        : 'border-[1.5px] border-newColColor'
                    )}
                  >
                    <div className="text-[20px] mobile:text-[18px] font-[500]">
                      {capitalize(key)}
                    </div>
                    <div className="text-[24px] mobile:text-[18px] font-[400]">
                      <span className="text-[44px] mobile:text-[30px] font-[600]">
                        $
                        {
                          value[
                            period === 'MONTHLY' ? 'month_price' : 'year_price'
                          ]
                        }
                      </span>{' '}
                      {period === 'MONTHLY'
                        ? t('billing_per_month', '/ month')
                        : t('billing_per_year', '/ year')}
                    </div>
                  </div>
                ),
                []
              )}
            </div>
            <div className="flex flex-col mt-[54px] gap-[24px] tablet:mt-[40px]">
              <div className="flex items-center justify-between gap-[12px]">
                <div className="text-[24px] font-[700]">
                  {t('billing_features', 'Features')}
                </div>
                <button
                  type="button"
                  aria-label={
                    featuresExpanded
                      ? t('billing_collapse_features', 'Collapse features')
                      : t('billing_expand_features', 'Expand features')
                  }
                  onClick={() => setFeaturesExpanded((v) => !v)}
                  className="flex h-[28px] w-[28px] items-center justify-center rounded-full text-textItemBlur hover:bg-newBgLineColor transition-colors"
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
                      featuresExpanded && 'rotate-180'
                    )}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
              <BillingFeatures tier={tier} expanded={featuresExpanded} />
            </div>
            <div className="flex flex-col mobile:hidden tablet:hidden">
              {/*<div>asd</div>*/}
              <FAQComponent />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

type FeatureItem = {
  key: string;
  defaultValue: string;
  prefix?: string | number;
  /** Shown only when plan cards / feature lists are expanded. */
  extra?: boolean;
};

export const useBillingFeatures = (
  tier: string,
  options?: { expanded?: boolean }
) => {
  const t = useT();
  const expanded = !!options?.expanded;
  const features = useMemo(() => {
    const currentPricing = pricing[tier];
    const channelsOr = currentPricing.channel;
    const list: FeatureItem[] = [];

    list.push({
      key: channelsOr === 1 ? 'billing_channel' : 'billing_channels',
      defaultValue: channelsOr === 1 ? 'channel' : 'channels',
      prefix: channelsOr,
    });

    list.push({
      key: 'billing_posts_per_month',
      defaultValue: 'posts per month',
      prefix:
        currentPricing.posts_per_month > 10000
          ? 'unlimited'
          : currentPricing.posts_per_month,
    });

    list.push({
      key: 'billing_x_via_addon',
      defaultValue: 'X (Twitter) via optional add-on',
    });

    if (currentPricing.team_members) {
      list.push({
        key: 'billing_unlimited_team_members',
        defaultValue: 'Unlimited team members',
      });
    }

    // Extra scheduling features (no hosted AI / Polotno).
    if (currentPricing.import_from_channels) {
      list.push({
        key: 'billing_import_from_channels',
        defaultValue: 'Import from channels',
        extra: true,
      });
    }
    if (currentPricing.public_api) {
      list.push({
        key: 'billing_public_api',
        defaultValue: 'Public API access',
        extra: true,
      });
    }
    if (currentPricing.webhooks) {
      list.push({
        key:
          currentPricing.webhooks > 1000
            ? 'billing_unlimited_webhooks'
            : 'billing_webhooks',
        defaultValue:
          currentPricing.webhooks > 1000 ? 'Unlimited webhooks' : 'webhooks',
        prefix:
          currentPricing.webhooks > 1000
            ? undefined
            : currentPricing.webhooks,
        extra: true,
      });
    }
    if (currentPricing.autoPost) {
      list.push({
        key: 'billing_auto_post',
        defaultValue: 'Auto-post',
        extra: true,
      });
    }
    if (currentPricing.community_features) {
      list.push({
        key: 'billing_community_features',
        defaultValue: 'Community features',
        extra: true,
      });
    }

    return expanded ? list : list.filter((f) => !f.extra);
  }, [tier, expanded]);

  const renderFeature = (feature: FeatureItem) => {
    const translatedText = t(feature.key, feature.defaultValue);
    if (feature.prefix === 'unlimited') {
      return `${t('billing_unlimited', 'Unlimited')} ${translatedText}`;
    }
    if (feature.prefix !== undefined) {
      return `${feature.prefix} ${translatedText}`;
    }
    return translatedText;
  };

  return features.map((feature) => ({
    key: feature.key,
    label: renderFeature(feature),
  }));
};

export const BillingFeatures: FC<{ tier: string; expanded?: boolean }> = ({
  tier,
  expanded = false,
}) => {
  const features = useBillingFeatures(tier, { expanded });

  return (
    <div className="grid grid-cols-2 mobile:grid-cols-1 gap-y-[8px] gap-x-[32px]">
      {features.map((feature) => (
        <div key={feature.key} className="flex items-center gap-[8px]">
          <div>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="17"
              height="17"
              viewBox="0 0 17 17"
              fill="none"
            >
              <path
                d="M11.825 0H4.84167C1.80833 0 0 1.80833 0 4.84167V11.8167C0 14.8583 1.80833 16.6667 4.84167 16.6667H11.8167C14.85 16.6667 16.6583 14.8583 16.6583 11.825V4.84167C16.6667 1.80833 14.8583 0 11.825 0ZM12.3167 6.41667L7.59167 11.1417C7.475 11.2583 7.31667 11.325 7.15 11.325C6.98333 11.325 6.825 11.2583 6.70833 11.1417L4.35 8.78333C4.10833 8.54167 4.10833 8.14167 4.35 7.9C4.59167 7.65833 4.99167 7.65833 5.23333 7.9L7.15 9.81667L11.4333 5.53333C11.675 5.29167 12.075 5.29167 12.3167 5.53333C12.5583 5.775 12.5583 6.16667 12.3167 6.41667Z"
                fill="currentColor"
              />
            </svg>
          </div>
          <div>{feature.label}</div>
        </div>
      ))}
    </div>
  );
};
