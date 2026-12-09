import { Injectable } from '@nestjs/common';
import { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';
import { ResendProvider } from '@gitroom/nestjs-libraries/emails/resend.provider';
import { EmptyProvider } from '@gitroom/nestjs-libraries/emails/empty.provider';
import { NodeMailerProvider } from '@gitroom/nestjs-libraries/emails/node.mailer.provider';
import { SesProvider } from '@gitroom/nestjs-libraries/emails/ses.provider';
import { TemporalService } from 'nestjs-temporal-core';
import { timer } from '@gitroom/helpers/utils/timer';
import { randomUUID } from 'crypto';

/**
 * Supertype email layout (patched; upstream used a flex/backdrop-filter card
 * that Gmail/Outlook strip). Table-based, inline styles only, 600px max.
 */
const BRAND = {
  logoUrl: 'https://supertype.in/logo/icon-192.png',
  siteUrl: 'https://supertype.in',
  supportEmail: 'help@supertype.in',
  company: 'MultiplyOne Online Services Private Limited',
  purple: '#682ee1',
  dark: '#0e0e0e',
  ink: '#111827',
  body: '#374151',
  muted: '#6b7280',
  canvas: '#f4f2fb',
  font: "'DM Sans', 'Segoe UI', Helvetica, Arial, sans-serif",
  display: "'Plus Jakarta Sans', 'Segoe UI', Helvetica, Arial, sans-serif",
};

function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Bulletproof pill button for call-to-action links inside email bodies. */
export function emailButton(url: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px;">
  <tr><td align="center" bgcolor="${BRAND.purple}" style="border-radius:999px;">
    <a href="${url}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:${BRAND.display};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${label}</a>
  </td></tr></table>`;
}

/** Small "button not working? copy this link" fallback under a CTA. */
export function emailFallbackLink(url: string) {
  return `<p style="margin:20px 0 0;font-size:13px;line-height:20px;color:${BRAND.muted};">Button not working? Copy and paste this link into your browser:<br /><a href="${url}" target="_blank" style="color:${BRAND.purple};word-break:break-all;">${url}</a></p>`;
}

/** Body for the "Activate your account" email (used by auth.service). */
export function activationEmailBody(url: string) {
  return `<p style="margin:0;">Welcome to Supertype! Confirm your email address to finish setting up your account and start scheduling your posts.</p>
${emailButton(url, 'Activate my account')}
${emailFallbackLink(url)}
<p style="margin:20px 0 0;font-size:13px;line-height:20px;color:${BRAND.muted};">Didn't sign up for Supertype? You can safely ignore this email.</p>`;
}

/** Body for the team-invite email (used by organization.service). */
export function inviteEmailBody(inviter: string, orgName: string, url: string) {
  return `<p style="margin:0;"><strong>${escapeHtml(inviter)}</strong> has invited you to join the <strong>${escapeHtml(orgName)}</strong> team on Supertype.</p>
${emailButton(url, 'Accept invitation')}
<p style="margin:16px 0 0;font-size:14px;line-height:22px;color:${BRAND.body};">This invitation expires in <strong>2 days</strong>.</p>
${emailFallbackLink(url)}`;
}

/** Body for the "Reset your password" email (used by auth.service). */
export function resetPasswordEmailBody(url: string) {
  return `<p style="margin:0;">We received a request to reset the password for your Supertype account. Click the button below to choose a new one.</p>
${emailButton(url, 'Reset my password')}
<p style="margin:16px 0 0;font-size:14px;line-height:22px;color:${BRAND.body};">This link expires in <strong>20 minutes</strong>.</p>
${emailFallbackLink(url)}
<p style="margin:20px 0 0;font-size:13px;line-height:20px;color:${BRAND.muted};">Didn't ask to reset your password? Ignore this email and your password stays the same.</p>`;
}

function renderEmailLayout({
  subject,
  body,
  settingsUrl,
  fromName,
}: {
  subject: string;
  body: string;
  settingsUrl: string;
  fromName: string;
}) {
  const preheader = escapeHtml(subject);
  const settingsLine = settingsUrl
    ? `You can change which emails you get in your <a href="${settingsUrl}" target="_blank" style="color:${BRAND.purple};text-decoration:underline;">notification settings</a>.<br />`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${BRAND.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${preheader}&#8202;&#847;&#8202;&#847;&#8202;&#847;&#8202;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.canvas}" style="background-color:${BRAND.canvas};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;">
      <tr><td bgcolor="${BRAND.dark}" style="background-color:${BRAND.dark};border-radius:16px 16px 0 0;padding:22px 32px;">
        <a href="${BRAND.siteUrl}" target="_blank" style="text-decoration:none;">
          <img src="${BRAND.logoUrl}" width="32" height="32" alt="" style="display:inline-block;vertical-align:middle;border:0;border-radius:8px;" />
          <span style="display:inline-block;vertical-align:middle;margin-left:10px;font-family:${BRAND.display};font-size:20px;font-weight:700;letter-spacing:-0.2px;color:#ffffff;">supertype</span>
        </a>
      </td></tr>
      <tr><td height="4" bgcolor="${BRAND.purple}" style="background:${BRAND.purple};background-image:linear-gradient(90deg,#682ee1,#bc6ff7);font-size:0;line-height:0;">&nbsp;</td></tr>
      <tr><td bgcolor="#ffffff" style="background-color:#ffffff;border-radius:0 0 16px 16px;padding:40px 32px 36px;">
        <h1 style="margin:0 0 16px;font-family:${BRAND.display};font-size:26px;line-height:34px;font-weight:800;letter-spacing:-0.3px;color:${BRAND.ink};">${escapeHtml(subject)}</h1>
        <div style="font-family:${BRAND.font};font-size:16px;line-height:26px;color:${BRAND.body};">
          ${body}
        </div>
        <p style="margin:32px 0 0;font-family:${BRAND.font};font-size:15px;line-height:24px;color:${BRAND.body};">— The ${escapeHtml(fromName)} team</p>
      </td></tr>
      <tr><td align="center" style="padding:24px 24px 0;font-family:${BRAND.font};font-size:12px;line-height:19px;color:${BRAND.muted};">
        ${settingsLine}Questions? Write to <a href="mailto:${BRAND.supportEmail}" style="color:${BRAND.purple};text-decoration:underline;">${BRAND.supportEmail}</a><br />
        <span style="color:#9ca3af;">${BRAND.company} · <a href="${BRAND.siteUrl}" target="_blank" style="color:#9ca3af;text-decoration:underline;">supertype.in</a></span>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

@Injectable()
export class EmailService {
  emailService: EmailInterface;
  constructor(private _temporalService: TemporalService) {
    this.emailService = this.selectProvider(process.env.EMAIL_PROVIDER!);
    console.log('Email service provider:', this.emailService.name);
    for (const key of this.emailService.validateEnvKeys) {
      if (!process.env[key]) {
        console.error(`Missing environment variable: ${key}`);
      }
    }
  }

  hasProvider() {
    return !(this.emailService instanceof EmptyProvider);
  }

  selectProvider(provider: string) {
    switch (provider) {
      case 'resend':
        return new ResendProvider();
      case 'nodemailer':
        return new NodeMailerProvider();
      case 'ses':
        return new SesProvider();
      default:
        return new EmptyProvider();
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    addTo: 'top' | 'bottom',
    replyTo?: string
  ) {
    if (!to || !subject) {
      return;
    }

    return this._temporalService.client
      .getRawClient()
      ?.workflow.start('sendSingleEmailWorkflow', {
        taskQueue: 'main',
        workflowId: `send_email_${randomUUID()}`,
        args: [{ to, subject, html, replyTo, addTo }],
      });
  }

  async sendEmailSync(
    to: string,
    subject: string,
    html: string,
    replyTo?: string
  ) {
    if (to.indexOf('@') === -1) {
      return;
    }

    if (!process.env.EMAIL_FROM_ADDRESS || !process.env.EMAIL_FROM_NAME) {
      console.log(
        'Email sender information not found in environment variables'
      );
      return;
    }

    const settingsUrl = `${process.env.FRONTEND_URL}/settings`;
    // Mail clients show an unsubscribe link next to the sender, it opens the
    // settings where the email notifications can be turned off
    const headers = process.env.FRONTEND_URL
      ? { 'List-Unsubscribe': `<${settingsUrl}>` }
      : undefined;

    const modifiedHtml = renderEmailLayout({
      subject,
      body: html,
      settingsUrl: process.env.FRONTEND_URL ? settingsUrl : '',
      fromName: process.env.EMAIL_FROM_NAME || 'Supertype',
    });

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const sends = await this.emailService.sendEmail(
          to,
          subject,
          modifiedHtml,
          process.env.EMAIL_FROM_NAME,
          process.env.EMAIL_FROM_ADDRESS,
          replyTo,
          headers
        );
        console.log(sends);
        return;
      } catch (err) {
        lastErr = err;
        console.log(`Email attempt ${attempt + 1}/3 failed:`, err);
        if (attempt < 2) {
          await timer(700);
        }
      }
    }
    console.log(`Email to ${to} failed after 3 attempts:`, lastErr);
  }
}
