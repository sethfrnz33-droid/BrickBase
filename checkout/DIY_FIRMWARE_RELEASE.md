# BrickOS DIY firmware launch contract — 2026-12-08

**Not enabled for purchase.** Target: C$30 CAD, compiled ESP32-S3 image, 16 MB flash / 8 MB PSRAM, five browser flash authorizations per paid account, free OTA updates. The site must not expose an unverified installer, charge money or publish proprietary firmware before launch gates pass.

## Release blockers
- Current BrickOS main R59 baseline has 8 MB flash defaults, no OTA slots, and no verified CAN path in the inspected gateway. Obtain the actual new release commit, configure and test the 16 MB/8 MB target and OTA rollback, verify CAN compatibility and published pinout. Build a reproducible validated firmware image and partition manifest.
- Customer account page and read-only Clerk session verification implemented; production Clerk instance, DNS, production keys, D1 and live end-to-end verification remain required. See CUSTOMER_ACCOUNTS.md. The existing private staff Access gate is separate.
- Implement separate digital Stripe checkout at CAD 3000 cents with no shipping, verified payment webhook, account-bound idempotent entitlement creation, refund/revocation handling and digital terms/tax review. Do not reuse the physical product shipping checkout or enable it prematurely.
- Provision a private D1 database using firmware-license-schema.sql and use reserveFirmwareFlash only after authenticating the purchaser; expose no public DB writes. Never accept account IDs, paid status, flash counts or price from the browser.
- Provision private artifact storage. The browser flasher must obtain an account-bound short-lived grant, verify the exact target and manifest, and use an audited ESP32-S3 Web Serial implementation. Charge one allowance before delivering flash bytes; retries of the same bounded grant do not charge again. Enforce five total grants per account transactionally. Grant expiration, authenticated artifact delivery, replay protection and device recovery need end-to-end tests before enabling.
- OTA is independent of browser flash quota: validate OTA image authenticity, target/partition compatibility and rollback. Updates are free for licensed installations; never charge a browser grant for OTA.
- Account-only browser access cannot prevent copying plaintext firmware after it reaches a customer-controlled machine. Strong device-level restrictions require a separately designed and validated device-bound protection mechanism; do not market browser quotas as uncopyable binaries.
- Never flash an ECU with the adapter installer. Use isolated bench validation, verify power and USB wiring, and preserve existing ECU command admission and safeguards.

The schema and quota module are internal groundwork only, not a deployed service. Keep existing hardware checkout activation unchanged.
