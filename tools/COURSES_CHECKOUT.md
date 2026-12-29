# Tier 1 course checkout

Paid enrollment for Foundations of Microbial Metallomics is implemented in this repository. Live card charges stay off until an operator sets the server-side flag. This document lists the environment variables and the steps required to turn live checkout on. Do not put secret values in git, tests, or pull request text.

## What the buyer sees

The Tier 1 enrollment card collects:

- the name to print on the ICS Certificate of Completion
- the buyer email address
- an optional companion digital Volume 1 textbook add-on

The server computes the charge. Client-submitted amounts are ignored.

| Item | Amount |
| --- | --- |
| Tier 1 founding price through January 31, 2027 | $249 USD |
| Tier 1 standard price from February 1, 2027 | $349 USD |
| Optional companion digital Volume 1 textbook | $140 USD |

## Default safety

`COURSES_LIVE_PAYMENTS` is off unless it is exactly `1`. With the flag off:

- `COURSES_CHECKOUT_MODE=stripe_live` cannot create a Checkout Session
- a live Stripe secret key is refused
- a live webhook (`livemode: true`) is not fulfilled

The default checkout mode is `mock`, which never contacts Stripe.

## Environment variables

| Name | Required for | Notes |
| --- | --- | --- |
| `COURSES_SESSION_SECRET` | All signed-in course actions | At least 32 characters. Server only. |
| `COURSES_CHECKOUT_MODE` | Checkout | `mock` (default), `stripe_test`, or `stripe_live`. |
| `COURSES_LIVE_PAYMENTS` | Live charges | Leave unset or any value other than `1` to keep live payments off. |
| `STRIPE_SECRET_KEY` | Stripe test or live Checkout | Test mode requires an `sk_test_` key. Live mode requires an `sk_live_` key and the live flag. |
| `COURSES_STRIPE_WEBHOOK_SECRET` | Webhook fulfillment | Signing secret for `POST /api/courses/webhook`. `STRIPE_WEBHOOK_SECRET` is accepted as a fallback. |
| `BLOB_READ_WRITE_TOKEN` | Private course records and textbook file | Private Vercel Blob store. Server only. |
| `COURSES_BLOB_READ_WRITE_TOKEN` | Optional textbook override | Used instead of `BLOB_READ_WRITE_TOKEN` when set. |
| `COURSES_COMPANION_VOL1_BLOB_PATH` | Companion textbook delivery | Private Blob pathname of the Volume 1 PDF. Falls back to `MM_VOL1_BLOB_PATH`, then `volume-1/mm-volume-1.pdf`. |
| `MM_VOL1_BLOB_PATH` | Existing Volume 1 download | Already used by `/volume-1/download`. |

The Volume 1 PDF is not stored in this repository. Supply the file in the private Blob store before buyers can download the add-on.

## Stripe webhook

Point a Stripe webhook endpoint at:

`https://microbialmetallomics.com/api/courses/webhook`

Subscribe at least to `checkout.session.completed`. The handler verifies the Stripe signature against the raw request body, ignores duplicate event IDs, and grants course access only after a paid session. If the buyer returns before the webhook arrives, `/api/courses/checkout-return` retrieves the Checkout Session from Stripe and fulfills the same enrollment idempotently.

## Steps to turn live checkout on

These steps are for a later approved launch. Do not run them from this draft change.

1. Confirm the private Blob store already holds course records and the Volume 1 PDF at the configured path.
2. In the Stripe Dashboard, create a webhook endpoint for `/api/courses/webhook` and store the signing secret as `COURSES_STRIPE_WEBHOOK_SECRET`.
3. Set `STRIPE_SECRET_KEY` to the live secret key.
4. Set `COURSES_CHECKOUT_MODE=stripe_live`.
5. Set `COURSES_SESSION_SECRET` if it is not already configured.
6. After a successful test-mode rehearsal, set `COURSES_LIVE_PAYMENTS=1`.
7. Place a live purchase only after the flag is on, then confirm the webhook grants portal access and, when selected, the companion textbook download.

To turn live payments off again, unset `COURSES_LIVE_PAYMENTS` or set it to any value other than `1`. New live Checkout Sessions will be refused immediately.
