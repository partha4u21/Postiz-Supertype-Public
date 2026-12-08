import {
  ClientInformation,
  PostDetails,
  PostResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { MastodonProvider } from '@gitroom/nestjs-libraries/integrations/social/mastodon.provider';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { Integration } from '@prisma/client';
import dayjs from 'dayjs';

const CALLBACK_PATH = '/integrations/social/mastodon-custom';

function normalizeInstanceUrl(raw: string) {
  let url = (raw || '').trim();
  if (!url) {
    throw new Error('Missing instance URL');
  }
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  // Strip trailing slash so `${url}/api/v1/apps` is well-formed.
  url = url.replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid instance URL: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid instance URL: ${raw}`);
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export class MastodonCustomProvider extends MastodonProvider {
  override identifier = 'mastodon-custom';
  // Shown as "Mastodon" in Add Channel; asks for instance URL then
  // auto-registers an OAuth app on that instance.
  override name = 'Mastodon';
  override maxConcurrentJob = 5; // Custom Mastodon instances typically have generous limits
  editor = 'normal' as const;

  private redirectUri() {
    return `${process.env.FRONTEND_URL}${CALLBACK_PATH}`;
  }

  async externalUrl(url: string) {
    const instanceUrl = normalizeInstanceUrl(url);
    const form = new FormData();
    form.append('client_name', 'Supertype');
    form.append('redirect_uris', this.redirectUri());
    form.append('scopes', this.scopes.join(' '));
    form.append('website', process.env.FRONTEND_URL!);

    let response: Response;
    try {
      response = await fetch(instanceUrl + '/api/v1/apps', {
        method: 'POST',
        body: form,
        // @ts-ignore - undici-only option; blocks SSRF to internal IPs
        dispatcher: getSsrfSafeDispatcher(),
      });
    } catch (err: any) {
      console.error('Mastodon app registration fetch failed', instanceUrl, err);
      throw new Error(
        `Could not reach Mastodon instance ${instanceUrl}. Check the URL and that the server is online.`
      );
    }

    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.client_id || !body?.client_secret) {
      console.error('Mastodon app registration rejected', instanceUrl, response.status, body);
      throw new Error(
        `Mastodon instance ${instanceUrl} rejected app registration (${response.status}).`
      );
    }

    return {
      client_id: body.client_id as string,
      client_secret: body.client_secret as string,
      // Returned so the controller can store the normalized host (not the raw input).
      instanceUrl,
    };
  }

  protected override generateUrlDynamic(
    customUrl: string,
    state: string,
    clientId: string,
    url: string
  ) {
    return `${customUrl}/oauth/authorize?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(
      `${url}${CALLBACK_PATH}`
    )}&scope=${this.scopes.join('+')}&state=${state}`;
  }

  // Controller passes ClientInformation as the sole argument (see
  // getIntegrationUrl). Upstream's (refresh, external) signature was wrong.
  override async generateAuthUrl(external?: ClientInformation) {
    const state = makeSecureId(6);
    const instanceUrl = normalizeInstanceUrl(external?.instanceUrl!);
    if (!external?.client_id) {
      throw new Error('Missing Mastodon client_id');
    }
    const url = this.generateUrlDynamic(
      instanceUrl,
      state,
      external.client_id,
      process.env.FRONTEND_URL!
    );

    return {
      url,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  // Parent dynamicAuthenticate hardcodes /integrations/social/mastodon;
  // token exchange must use the same redirect_uri as app registration.
  override async authenticate(
    params: {
      code: string;
      codeVerifier: string;
      refresh?: string;
    },
    clientInformation?: ClientInformation
  ) {
    const form = new FormData();
    form.append('client_id', clientInformation?.client_id!);
    form.append('client_secret', clientInformation?.client_secret!);
    form.append('code', params.code);
    form.append('grant_type', 'authorization_code');
    form.append('redirect_uri', this.redirectUri());
    form.append('scope', this.scopes.join(' '));

    const instanceUrl = normalizeInstanceUrl(clientInformation?.instanceUrl!);
    const tokenInformation = await (
      await this.fetch(`${instanceUrl}/oauth/token`, {
        method: 'POST',
        body: form,
      })
    ).json();

    const personalInformation = await (
      await this.fetch(`${instanceUrl}/api/v1/accounts/verify_credentials`, {
        headers: {
          Authorization: `Bearer ${tokenInformation.access_token}`,
        },
      })
    ).json();

    return {
      id: personalInformation.id,
      name: personalInformation.display_name || personalInformation.acct,
      accessToken: tokenInformation.access_token,
      refreshToken: 'null',
      expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
      picture: personalInformation?.avatar || '',
      username: personalInformation.username,
    };
  }

  // The user's instance URL, saved encrypted at connection time. Falls back to
  // the default instance for legacy integrations that predate storing it.
  private instanceUrl(integration?: Integration) {
    try {
      const { instanceUrl } = JSON.parse(
        AuthService.fixedDecryption(integration?.customInstanceDetails || '')
      );
      return normalizeInstanceUrl(
        instanceUrl || process.env.MASTODON_URL || 'https://mastodon.social'
      );
    } catch (err) {
      return process.env.MASTODON_URL || 'https://mastodon.social';
    }
  }

  override async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    return this.dynamicPost(
      id,
      accessToken,
      this.instanceUrl(integration),
      postDetails
    );
  }

  // checkPostStatus / finalizePost are inherited as-is: the instance url
  // travels inside pendingData, set here once.
  override async postPending(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    return this.dynamicPostPending(
      id,
      accessToken,
      this.instanceUrl(integration),
      postDetails
    );
  }

  override async comment(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    return this.dynamicComment(
      id,
      postId,
      lastCommentId,
      accessToken,
      this.instanceUrl(integration),
      postDetails
    );
  }
}
