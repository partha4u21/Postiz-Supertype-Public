import {
  AuthProvider,
  AuthProviderAbstract,
} from '@gitroom/backend/services/auth/providers.interface';

/**
 * Wallet (Solana) login is disabled for this fork — we do not take
 * responsibility for crypto-wallet authentication.
 * Provider stays registered so Nest DI is unchanged, but every call fails
 * immediately: getUser returns false, which the auth service treats as
 * "Invalid user" / "Invalid provider token".
 */
@AuthProvider({ provider: 'WALLET' })
export class WalletProvider extends AuthProviderAbstract {
  generateLink(_params?: { publicKey?: string }): string {
    throw new Error('Wallet login is disabled');
  }

  async getToken(_code: string, _redirectUri?: string): Promise<string> {
    throw new Error('Wallet login is disabled');
  }

  getUser(_providerToken: string): false {
    return false;
  }
}
