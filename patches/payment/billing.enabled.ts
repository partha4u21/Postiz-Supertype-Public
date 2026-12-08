/**
 * Billing is on when either Stripe or Dodo Payments is configured.
 * Stripe remains available; Dodo is the active web processor for this fork.
 */
export function isBillingEnabled(): boolean {
  return !!(
    process.env.STRIPE_PUBLISHABLE_KEY || process.env.DODO_PAYMENTS_API_KEY
  );
}
