# Recruiter Screen Question Bank & STAR Stories

## Primary for this round

### Question 1: Tell me about your background and how your career has evolved over the past 8+ years.

**What it tests:** Career direction, growing technical scope, and how clearly you tell it.

**Suggested answer:** Go in order: REST services at Cascade Software Labs, streaming pipelines at Kinetics, then partner integrations and webhook reliability at Meridian. Name the thread that ties them together: the failures you find most interesting happen where two systems meet, and each move took you closer to that work.

### Question 2: Why Parcelwren, and why the Carrier Integrations team specifically?

**What it tests:** Whether your reason fits this company and this work.

**Suggested answer:** "Parcelwren’s customers are small shops, and a broken carrier connection stops them from shipping that day. At Meridian I lead integration adapters that handle 45M transactions a month, so I know how much work it takes to keep many partners reliable at once. I want to do that work where I can see who it helps."

### Question 3: Can you share an example of a high-severity production integration bug you led to resolution?

**What it tests:** Root-cause analysis, system design, and leading under pressure.

**Suggested answer (STAR):**

- **Situation:** At Meridian, webhook events were being dropped whenever a partner had an outage.
- **Task:** Stop losing events without asking partners to change their code.
- **Action:** I used PostgreSQL queries to see which accounts were affected, then designed a validation and retry pipeline on Redis and Node.js with exponential backoff and a dead-letter queue. I added synthetic probes to spot partner regressions sooner.
- **Result:** Events are no longer dropped during partner outages, and the integrations have held 99.99% uptime.

### Question 4: How do you handle partner engineering teams who insist the bug is on your side?

**What it tests:** Diplomacy, clear communication, and evidence.

**Suggested answer:** "I check our side first, and I say so. Then I send something they can run: the time, the request ID, a cURL command, and the difference between the response we got and the one in their documentation. Once both teams see the same failure, the conversation is about the fix and no longer about whose fault it is."

## Questions to ask the recruiter

1. How does the Carrier Integrations team split its time between new carriers and keeping current connections healthy?
2. How does the team usually find out that a carrier has changed its API: from monitoring, from the carrier, or from a shop?
3. How do support and Carrier Integrations work together when a shop reports a missing label or tracking event?
