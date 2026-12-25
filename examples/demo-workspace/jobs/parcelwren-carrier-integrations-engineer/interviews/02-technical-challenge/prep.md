# Technical Challenge & Debugging Prep — Parcelwren Carrier Integrations

## Round Objectives
- **Assessment Style:** 60-minute hands-on debugging and architecture walkthrough.
- **Key Focus:** Repairing a broken carrier webhook integration, spotting payload schema drift, handling HTTP 429 rate limits, and checking HMAC request signatures.

## Core Mindset for Carrier Integrations
1. **Check your own side first:** Look at your request headers, timestamps, and payloads before you blame the carrier.
2. **Idempotency & Retries:** When an API call fails, how do you make sure a retry does not buy the same label twice or record a tracking event twice?
3. **Make it easy to reproduce:** Send the carrier's engineers cURL commands with timestamps and payload hashes, so they can see the failure for themselves.
