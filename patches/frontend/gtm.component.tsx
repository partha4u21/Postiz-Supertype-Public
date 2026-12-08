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

/**
 * Google Ads conversion helper (delayed navigation).
 * Fires ads_conversion_SUBSCRIBE_PAID_1, then navigates once the hit is sent
 * (or after event_timeout).
 */
export function gtagSendEvent(url: string): boolean {
  const callback = () => {
    if (typeof url === 'string') {
      window.location.href = url;
    }
  };

  if (typeof window.gtag === 'function') {
    window.gtag('event', 'ads_conversion_SUBSCRIBE_PAID_1', {
      event_callback: callback,
      event_timeout: 2000,
    });
  } else {
    callback();
  }

  return false;
}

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
