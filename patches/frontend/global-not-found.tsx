import type { Metadata } from 'next';
import { jakartaSans } from '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font';

/**
 * Supertype branded 404 for the app (app.supertype.in).
 *
 * The app has several root layouts (route groups), so no group's not-found
 * applies to unmatched URLs and Next.js showed its plain default page.
 * global-not-found renders its own <html>, so it is fully self-contained:
 * inline styles only, no app providers.
 */
export const metadata: Metadata = {
  title: 'Page not found — Supertype',
  robots: { index: false },
};

const purple = '#682ee1';
const purpleSoft = '#bc6ff7';

export default function GlobalNotFound() {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
      </head>
      <body
        className={jakartaSans.className}
        style={{
          margin: 0,
          minHeight: '100vh',
          background: '#0E0E0E',
          color: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box',
          backgroundImage:
            'radial-gradient(600px 380px at 85% 0%, rgba(104,46,225,0.35), transparent 70%), radial-gradient(480px 320px at 0% 100%, rgba(188,111,247,0.16), transparent 70%)',
        }}
      >
        <main
          style={{
            width: '100%',
            maxWidth: '560px',
            background: '#1A1919',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '16px',
            padding: '48px 32px',
            textAlign: 'center',
            boxShadow: '0 30px 80px rgba(0,0,0,0.45)',
          }}
        >
          <a
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
              color: '#ffffff',
              textDecoration: 'none',
              fontWeight: 800,
              fontSize: '22px',
              letterSpacing: '-0.3px',
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" width={34} height={34} style={{ borderRadius: '8px' }} />
            supertype
          </a>

          <p
            aria-hidden="true"
            style={{
              margin: '32px 0 0',
              fontSize: '120px',
              lineHeight: 1,
              fontWeight: 800,
              letterSpacing: '-4px',
              background: `linear-gradient(120deg, #ffffff 15%, ${purpleSoft} 100%)`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            404
          </p>

          <h1
            style={{
              margin: '16px 0 0',
              fontSize: '26px',
              lineHeight: 1.25,
              fontWeight: 700,
              letterSpacing: '-0.3px',
            }}
          >
            This page took a different route
          </h1>
          <p
            style={{
              margin: '12px auto 0',
              maxWidth: '400px',
              color: '#A3A3A3',
              fontSize: '16px',
              lineHeight: 1.6,
            }}
          >
            The link may be broken, or the page may have moved. Head back to
            your calendar to keep things on schedule.
          </p>

          <div
            style={{
              marginTop: '28px',
              display: 'flex',
              gap: '12px',
              justifyContent: 'center',
              flexWrap: 'wrap',
            }}
          >
            <a
              href="/launches"
              style={{
                display: 'inline-block',
                padding: '13px 26px',
                borderRadius: '999px',
                background: purple,
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '15px',
                textDecoration: 'none',
              }}
            >
              Go to my calendar
            </a>
            <a
              href="/auth/login"
              style={{
                display: 'inline-block',
                padding: '12px 25px',
                borderRadius: '999px',
                border: '1px solid rgba(255,255,255,0.35)',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '15px',
                textDecoration: 'none',
              }}
            >
              Sign in
            </a>
          </div>

          <p style={{ margin: '28px 0 0', color: '#8C8C8C', fontSize: '13px' }}>
            Need help? Write to{' '}
            <a href="mailto:help@supertype.in" style={{ color: purpleSoft }}>
              help@supertype.in
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
