# Technical Challenge Brief: Carrier Webhook Rate-Limit & Signature Mismatch

## Scenario
A regional carrier ("Bramblecourt Couriers", made up) reports that Parcelwren has stopped accepting its tracking events. Tracking for thousands of parcels is out of date, and shops are writing to support.

## Telemetry Symptoms
1. **HTTP 401 Unauthorized:** 60% of the carrier's incoming webhooks fail with `ERR_INVALID_SIGNATURE`.
2. **HTTP 429 Too Many Requests:** When Parcelwren asks the carrier for the missed events, the carrier's gateway answers 429, and the backlog keeps growing.

## Engineering Tasks
- **Task 1 (Signature Verification):** Inspect the HMAC-SHA256 signature check. Find out why clock drift or the encoding of the raw payload causes valid signatures to be rejected.
- **Task 2 (Recovery & Backoff):** Build a retry mechanism with a token bucket rate limit and jitter, so catching up does not overload the carrier's gateway again.
- **Task 3 (Partner Communication):** Write a short technical update to the carrier's API team: the cause, what you did right away, and how both sides can prevent it.
