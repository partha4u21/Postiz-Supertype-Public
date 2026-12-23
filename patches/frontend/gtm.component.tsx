'use client';

import Script from 'next/script';
import { FC, useEffect } from 'react';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useVariables } from '@gitroom/react/helpers/variable.context';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

// Google Ads conversion events. The Google Ads conversion actions match these
// event names, so keep them stable.
const PAID_EVENT = 'ads_conversion_SUBSCRIBE_PAID_1';
const SIGN_UP_EVENT = 'ads_conversion_SIGN_UP_1';
const BEGIN_CHECKOUT_EVENT = 'begin_checkout';

const PENDING_CHECKOUT_KEY = 'gtm_pending_checkout';
const PENDING_SIGN_UP_KEY = 'gtm_pending_sign_up';

// Same stub the google-ads-gtag script defines. Events pushed before gtm.js
// loads wait in dataLayer, so a conversion is never lost to load order.
function ensureGtag() {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }
}

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Called when the user clicks Subscribe, just before the redirect to the
 * payment page. This is NOT the paid conversion: it sends begin_checkout
 * (keep it Secondary in Google Ads) and remembers the plan value so
 * firePaidConversion can report it once the payment is confirmed.
 */
export function gtagSendEvent(
  url: string,
  checkout?: { value?: number; currency?: string }
): boolean {
  let navigated = false;
  const callback = () => {
    if (navigated || typeof url !== 'string') {
      return;
    }
    navigated = true;
    window.location.href = url;
  };

  const currency = checkout?.currency || 'USD';
  storage()?.setItem(
    PENDING_CHECKOUT_KEY,
    JSON.stringify({ value: checkout?.value, currency })
  );

  if (typeof window.gtag === 'function') {
    window.gtag('event', BEGIN_CHECKOUT_EVENT, {
      value: checkout?.value,
      currency,
      event_callback: callback,
      event_timeout: 2000,
    });
    // window.gtag is only a dataLayer stub. When GTM is blocked (ad
    // blockers, Firefox tracking protection) or no Google tag consumes the
    // event, neither event_callback nor event_timeout ever runs, so the
    // checkout redirect must not depend on them.
    window.setTimeout(callback, 2000);
  } else {
    callback();
  }

  return false;
}

/**
 * The paid conversion. Call only after /billing/check/:id reports the
 * subscription as active (status 2), so abandoned or failed checkouts never
 * count. Sent at most once per checkout id.
 */
export function firePaidConversion(checkId: string) {
  if (!checkId || typeof window === 'undefined') return;
  ensureGtag();
  const store = storage();
  const sentKey = `gtm_paid_${checkId}`;
  if (store?.getItem(sentKey)) return;

  let pending: { value?: number; currency?: string } = {};
  try {
    pending = JSON.parse(store?.getItem(PENDING_CHECKOUT_KEY) || '{}');
  } catch {
    pending = {};
  }
  const currency = pending.currency || 'USD';

  window.gtag!('event', PAID_EVENT, {
    transaction_id: checkId,
    value: pending.value,
    currency,
  });
  window.dataLayer?.push({
    event: 'purchase_confirmed',
    transaction_id: checkId,
    value: pending.value,
    currency,
  });
  store?.setItem(sentKey, '1');
  store?.removeItem(PENDING_CHECKOUT_KEY);
}

/**
 * Called right after a successful registration. The page navigates away at
 * once, which can drop a hit queued in dataLayer before gtm.js reads it, so
 * the event is stored and SignUpTracker sends it on the next page.
 */
export function queueSignUpConversion() {
  storage()?.setItem(PENDING_SIGN_UP_KEY, '1');
}

function flushSignUpConversion() {
  const store = storage();
  if (!store?.getItem(PENDING_SIGN_UP_KEY)) return;
  if (typeof window.gtag !== 'function') return;
  window.gtag('event', SIGN_UP_EVENT);
  window.dataLayer?.push({ event: 'sign_up' });
  store.removeItem(PENDING_SIGN_UP_KEY);
}

/** Sends a sign-up conversion queued on the registration page. */
export const SignUpTracker: FC = () => {
  useEffect(() => {
    // gtag is defined by an afterInteractive script, so retry briefly.
    const id = window.setInterval(flushSignUpConversion, 1000);
    const stop = window.setTimeout(() => window.clearInterval(id), 10000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(stop);
    };
  }, []);
  return null;
};

export const TrialTracker: FC = () => {
  const user = useUser();
  const { googleAdsId, googleAdsTrialTracking } = useVariables();
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !user?.id ||
      !window.gtag ||
      !googleAdsId ||
      !googleAdsTrialTracking
    )
      return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('trialStart') !== 'true') return;
    const key = `gtm_start_trial_${user?.id}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    window.gtag('event', 'conversion', {
      send_to: `${googleAdsId}/${googleAdsTrialTracking}`,
      transaction_id: user.id,
    });
  }, [user, googleAdsId, googleAdsTrialTracking]);
  return null;
};

export const GoogleTagManagerComponent: FC<{ gtmId?: string }> = ({
  gtmId,
}) => {
  if (!gtmId) {
    return null;
  }

  // Load gtm.js from Google at runtime. Do not rely on build-time /g.js —
  // NEXT_PUBLIC_GTM_ID is only set when the container starts, so fetch-gtm
  // skips during image build and /g.js 404s in production.
  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(
          gtmId
        )}`}
        strategy="afterInteractive"
      />

      <Script id="google-ads-gtag" strategy="afterInteractive">
        {`
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${gtmId}');
  `}
      </Script>
    </>
  );
};
