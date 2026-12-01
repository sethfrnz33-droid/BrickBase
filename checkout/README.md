# Brick ECU production checkout

Production Worker: `brickbase`, custom domains brickecu.com and orders.brickecu.com. Deploy the repository root with `npx wrangler deploy`. The deployed entry point accepts only live payment and order routes. Old test pages, scripts and APIs return 404; historical test records remain in Stripe's test environment. Automated regression fixtures remain accessible only through the internal test module and CI.

## Production configuration

- `STRIPE_LIVE_KEY`: dedicated limited-permission live key (legacy rk_live_ or unified sk_live_); Checkout Sessions write; Shipping Rates, Products and Prices write for inline objects; PaymentIntents and Charges read for verification.
- `STRIPE_LIVE_WEBHOOK_SECRET`: signed live Stripe Workbench destination at https://brickecu.com/api/checkout-live/webhook for checkout.session.completed, checkout.session.async_payment_succeeded and checkout.session.async_payment_failed.
- `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`: encrypted runtime secrets, Gmail send-only scope, production OAuth. Order, packing and shipping email claims stored in the existing SQLite Durable Object. Do not delete its storage or migrate its identity.
- Cloudflare Access protects the entire private hostname, with exact owner email and MFA; the Worker independently verifies signed JWT, issuer, audience and expiry. No additional admin password.

## Launch gate

Keep LIVE_CHECKOUT_ENABLED=false until actual shipping rates and supported destinations, seller disclosures, tax obligations, approved terms, webhook verification and edge rate limiting are confirmed. Configure LIVE_ALLOWED_COUNTRIES, LIVE_SHIPPING_RATES_VERIFIED, LIVE_TAX_MODE, LIVE_TERMS_APPROVED, LIVE_WEBHOOK_VERIFIED accordingly. Never use test shipping fixtures or fake verification flags. See the root README. No real payment is authorized by this cleanup.

Order desk: https://orders.brickecu.com/. Checkout: https://brickecu.com/checkout-live.html. Preflight and email recovery controls are collapsed by default. Packing and shipping require a fresh Stripe payment review; refunds/disputes block fulfillment. Canada Post labels are purchased separately. Run `node --test scripts/checkout-test.mjs` to verify automated regression and production route isolation. Actual live payment and webhook delivery still require account-side verification before launch.

A key prefix indicates live mode, not the permission scope of a unified key. Configure only the listed permissions in Stripe; never use the default full-access key. The Worker checks format and mode, not the Dashboard permission configuration.

## Shipping policy (prelaunch)

Canada: BrickOS CAD $20 via extra-small Canada Post prepaid flat-rate box; Big Brick CAD $25 via medium prepaid flat-rate box. Both include the carrier's limited CAD $100 liability, with no additional insurance purchased. Confirm packaging fit and 5 kg limit. International: use ordinary cartons with equivalent dimensions (22.5 × 15.5 × 7.62 cm and 37.9 × 26 × 12 cm), estimated packed weights 0.5 kg and 1 kg, respectively. Confirm actual packed dimensions and weight before launch. The calculator requests no extra coverage or signature and selects the lowest returned tracked service from the explicit service-code allowlist. No quote means no checkout. Country eligibility is controlled by LIVE_ALLOWED_COUNTRIES; verify service availability and customs restrictions. Canadian flat-rate boxes are not international postage. Carrier label purchase remains manual.

The protected order desk previews the same policy. Public checkout requires all launch gates; international quote amounts and service codes are revalidated server-side immediately before creating a Stripe session. The US quote requires a ZIP code; Stripe-hosted checkout cannot lock it. A changed ZIP is flagged for manual resolution/refund and blocks fulfillment; customer confirmation warns of the hold. Do not enable live checkout before testing this flow and verifying the deployed quote and session rate limiters. No payment or label was created by this update.

Live webhook transport verified on November 30, 2026 (Pacific): Stripe event `evt_1Uhi4IJHknXzw4BJjr4G2aSQ` (`customer.created`) returned by the successful-delivery filter with zero pending webhooks. Original checkout event subscriptions restored. This verifies live delivery and signature acceptance, not actual paid-order processing or email delivery. No payment was created; other launch gates remain unchanged.

### Canada Post diagnostic
Use Verify Canada Post connections in the protected order desk. It requests an OAuth token from the documented production gateway, then performs a non-billing Rating services GET probe. It accepts CANADAPOST_RATING_CLIENT_ID / CANADAPOST_RATING_CLIENT_SECRET (or the original CANADAPOST_CLIENT_ID / CANADAPOST_CLIENT_SECRET pair), and optionally CANADAPOST_SHIPPING_CLIENT_ID / CANADAPOST_SHIPPING_CLIENT_SECRET. If no separate shipping pair is configured, the rating pair is shared. A partially configured pair is reported rather than silently replaced. Optional CANADAPOST_PLATFORM_ID supplies the platform-id header when issued by Canada Post. OAuth success does not prove Shipping API entitlement, and a successful services lookup does not prove actual parcel prices. No credentials or tokens are returned to the browser; no shipment, label or payment is created. Launch flags remain unchanged.

Canada Post diagnostic v3 sends OAuth client credentials in the HTTP Basic Authorization header (rather than form fields), matching the working request example in the Canada Post developer forum: https://forum.developer-developpeur.canadapost-postescanada.ca/t/production-rating-api-not-working/114. The form carries only client_credentials grant and merchant scope. The service probe uses the production URL and a Bearer token; platform-id is omitted unless explicitly configured. An HTTP 401 subscription_not_found after this change is not a verified local code fault; Canada Post must investigate the entitlement. No launch flag is changed.

### Live quote preview
Use the protected order desk to test domestic flat rates and international quotes, including USA ZIP codes. The carrier request uses the same provisional origin V0H1Z0 and standard carton sizes listed above. Optional CANADAPOST_CUSTOMER_NUMBER selects commercial pricing. Confirm actual package weights, international rates, service eligibility and account-side Stripe behavior before setting LIVE_SHIPPING_RATES_VERIFIED. No additional coverage or signature is requested under the current store policy.

### Checkout rate limiting
Wrangler provisions separate Cloudflare Workers rate-limit bindings for quote (12 requests/minute per source IP) and payment-session creation (5/minute per source IP). Both must exist for checkout availability. Provider requests are blocked with HTTP 429 when limited and HTTP 503 if the binding fails. These counters are per Cloudflare location, not global quotas. Verify the bindings after deployment in the order desk. No manual LIVE_RATE_LIMIT_READY flag is needed.
