# Staging billing acceptance, 2026-12-03
- Preserve both active sandbox subscriptions until Plus custom URL acceptance is complete.
- Cancellation harness uses exact fictional Plus UUID and test API key, explicit confirmation, real Stripe sandbox history, pinned API version, server ownership/price checks, and existing refund policy. Preview performs no writes. The real cancellation button is destructive only to the fictional Plus subscription; do not use it before the customer tests finish.
- 30-day initial and 5-day renewal windows are inclusive elapsed 24-hour days. Overlapping qualifying charges require manual review. Outside window stops renewal at paid period end.
- Actual sandbox cancellation/refund and failed-payment webhook delivery remain outstanding. Rollback SQL tests only simulate a local failed membership and paid recovery, not actual Stripe failures.
- Do not merge staging fixtures to production. No external provider activity or live Stripe billing.
