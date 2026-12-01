# Brick ECU production checkout

Production Worker: `brickbase`, custom domains brickecu.com and orders.brickecu.com. Deploy the repository root with `npx wrangler deploy`. The deployed entry point accepts only live payment and order routes. Old test pages, scripts and APIs return 404; historical test records remain in Stripe's test environment. Automated regression fixtures remain accessible only through the internal test module and CI.

## Production configuration

- `STRIPE_LIVE_KEY`: dedicated limited-permission live key (legacy rk_live_ or unified sk_live_); Checkout Sessions write; Shipping Rates, Products and Prices write for inline objects; PaymentIntents and Charges read for verification.
- `STRIPE_LIVE_WEBHOOK_SECRET`: signed live Stripe Workbench destination at https://brickecu.com/api/checkout-live/webhook for checkout.session.completed, checkout.session.async_payment_succeeded and checkout.session.async_payment_failed.
- `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`: encrypted runtime secrets, Gmail send-only scope, production OAuth. Order, packing and shipping email claims stored in the existing SQLite Durable Object. Do not delete its storage or migrate its identity.
- Cloudflare Access protects the entire private hostname, with exact owner email and MFA; the Worker independently verifies signed JWT, issuer, audience and expiry. No additional admin password.

## Launch gate

Keep LIVE_CHECKOUT_ENABLED=false until actual shipping rates and supported destinations, seller disclosures, tax obligations, approved terms, webhook verification and edge rate limiting are confirmed. Configure LIVE_ALLOWED_COUNTRIES, LIVE_SHIPPING_RATES_JSON, LIVE_SHIPPING_RATES_VERIFIED, LIVE_TAX_MODE, LIVE_TERMS_APPROVED, LIVE_WEBHOOK_VERIFIED and LIVE_RATE_LIMIT_READY accordingly. Never use test shipping fixtures or fake verification flags. See the root README. No real payment is authorized by this cleanup.

Order desk: https://orders.brickecu.com/. Checkout: https://brickecu.com/checkout-live.html. Preflight and email recovery controls are collapsed by default. Packing and shipping require a fresh Stripe payment review; refunds/disputes block fulfillment. Canada Post labels are purchased separately. Run `node --test scripts/checkout-test.mjs` to verify automated regression and production route isolation. Actual live payment and webhook delivery still require account-side verification before launch.

A key prefix indicates live mode, not the permission scope of a unified key. Configure only the listed permissions in Stripe; never use the default full-access key. The Worker checks format and mode, not the Dashboard permission configuration.

## Approved shipping methods (rates not yet approved)

Canada: BrickOS uses a Canada Post extra-small prepaid flat-rate box (published price CAD $18.99 as of November 30, 2026; 5 kg maximum, CAD $100 included liability coverage, no additional coverage). Proposed customer charge CAD $20 remains subject to confirming packaging fit and total cost. Big Brick uses a separately purchased tracked parcel label with CAD $800 liability coverage and signature; no flat-rate box. Obtain actual carrier quotes using the final packed dimensions, actual weight and sender/destination postal codes; no provisional CAD $35 price is approved. International orders require destination-specific quotes and eligible tracked services; verify coverage and signature availability for Big Brick. Reference: https://www.canadapost-postescanada.ca/cpc/en/support/articles/parcel-services-shipping-in-canada/coverage-options.page and https://www.canadapost-postescanada.ca/cpc/en/personal/stamps-and-packaging/flat-rate-box.page. The owner purchases postage and coverage manually; dashboard guidance does not buy or verify a policy. Do not set LIVE_SHIPPING_RATES_VERIFIED until rates are confirmed.

### Prelaunch connection check and Canada draft
The private order desk has a read-only connection check: lists at most one Stripe Checkout Session, refreshes Gmail OAuth, checks the notification binding, and exercises the local webhook HMAC verifier. It creates no payment or email and cannot establish actual Stripe webhook delivery. The committed Canadian shipping draft is BrickOS CAD $20 only; Big Brick and international destinations remain quote-only until actual insured rates are approved. A country can have a rate for only one product; the server rejects missing rates and public purchase links remain hidden until the launch gate passes. The draft is not approval. LIVE_CHECKOUT_ENABLED and LIVE_SHIPPING_RATES_VERIFIED remain false. Do not mark other pending checks as ready without evidence.

Live webhook transport verified on November 30, 2026 (Pacific): Stripe event `evt_1Uhi4IJHknXzw4BJjr4G2aSQ` (`customer.created`) returned by the successful-delivery filter with zero pending webhooks. Original checkout event subscriptions restored. This verifies live delivery and signature acceptance, not actual paid-order processing or email delivery. No payment was created; other launch gates remain unchanged.
