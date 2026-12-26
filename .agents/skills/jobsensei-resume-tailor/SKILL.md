---
name: jobsensei-resume-tailor
description: Revise an existing JobSensei public resume from pinned career evidence without creating change plans or audit documents.
---

# Lean JobSensei Resume Tailor

Use the candidate profile fields exposed in `application_context.json.candidate` and `resumeTemplate` for the artifact prefix, career direction, employer structure, and preferences. Never assume fixed names or employers.

Use this skill only when the user explicitly asks to revise a resume for an existing canonical job. New JD runs are owned entirely by `$jobsensei-application-pipeline`.

Read `.sensei/application_run.json`, `.sensei/application_context.json` (its `requirements` are the posting's), and the current public resume. Do not read sibling jobs, previous tailored resumes, fallback references, or raw context outside the pinned application context.

Revise only the resume section of `.sensei/application_bundle.json`, keeping exact routed evidence IDs beside every edited skills line and bullet. Finalization derives the legacy draft and evidence map.

Do not create `resume_change_plan.md`, `resume_audit.json`, `resume_audit.md`, README, checklist, or a second resume filename.

Requirements:

- What to change is owned by the `Skills` and `Bullets` lines in the snapshot `instructions`: which skills to pick, when a bullet is rewritten, and how many may be. That includes earlier roles.
- Unchanged base-resume bullets are the candidate's own approved claims and keep the `evidenceIds` listed in `baselineBullets` (often none). Every rewritten or new claim must trace to evidence rows; the base resume's own lines count as evidence (`base:` rows; the snapshot instructions own this rule). Never borrow an unrelated evidence ID.
- Frame rewritten bullets with the base resume's confidence: describe the kind of work strongly, without numbers that imply volume, and never add an event, metric, tool, or ownership that did not happen.
- Never name clients or partners; describe them by industry instead (naming the industry is fine).
- Follow `.sensei/application_context.json.resumePlan` as the run's deterministic allocation. Length and bullet counts are owned by the snapshot `instructions`.
- If `resumePlan.customerFacingRole` is true, follow the customer-facing line in the snapshot `instructions`, using only `customerFacingEvidenceIds`.
- Follow the plan's allocation and profile preferences while preserving employer boundaries, timeline scope, and denylist limits.
- Which work is current and which is earlier follows the timing rule in the career-evidence skill (owner): bullets for an earlier phase never describe current responsibilities.
- Resume summary: follow the pipeline skill's summary rule (`resumeTemplate.summary.editable`).
- Proven wording: follow the `provenLines` instruction in `application_context.json` (owner); do not open other bullet files.
- Do not add a duplicate or unsupported bullet merely to reach a target.
- Rank evidence by JD relevance (40%), evidence strength (25%), verified recency (20%), and role representation (15%). Relevance and truthfulness come before recency.
- For the current employer, prefer selected non-LinkedIn structured project evidence. LinkedIn corroborates chronology and older-role or education history; it must not replace richer project evidence because its wording overlaps the JD.
- Treat only evidence with `isOngoing: true` as current. Completed current-year work is recent and cannot be presented as a continuing responsibility.
- Lead the current employer with current or recent relevant work, then use older directly relevant functional or technical foundation.
- When a bullet is rewritten, preserve the selected claim's action, employer, timeline, ownership, and scope; the JD may change priority and supported terminology, not the meaning of the work. A single client, partner, or person in the claim becomes the general kind (regular work, not one instance; the pipeline skill owns this rule).
- Select the five or six highest-value requirements first. Copy exact evidence IDs from the pinned snapshot; never construct shorthand IDs, and never treat one corroboration-required row as direct proof.
- Apply `context/application_voice_profile.md` last, as a wording-only pass.
- Treat the highest-priority evaluation requirements as emphasis guidance, not a requirement to make every line imitate the JD. Unsupported requirements never become keywords in candidate history.
- For an `adjacent` keyword, state the strongest supported underlying capability without implying the exact unsupported tool, tier, domain, or scope.
- Treat semantic evidence as valid when it supports the same capability, but never infer a named tool or elevated responsibility from a generic activity. Do not convert troubleshooting into Tier 2/3 support, task tracking into JIRA, responsiveness into SLA compliance, customer work into Salesforce/community ownership, or analytics exposure into production ownership.
- Tell the authentic career story defined by the candidate profile and selected evidence. Describe supported work and mechanics rather than parroting the JD.
- Use plain skills headings and concrete items. Omit decorative categories and unsupported phrases such as `Prompt Architecture`, `Fullstack Feature Shipping`, or production scope that exists only in the JD or base resume.
- Start each rewritten bullet with a natural, accurate action and name the concrete tool or mechanism. Include purpose or result only when the evidence states it; do not force a fixed verb list or invent an outcome to complete a writing formula.
- When specialized domain requirements (e.g., AI workflows, data engineering, financial modeling, enterprise negotiation, talent operations) are top requirements and the routed packet contains eligible evidence, show it in experience, not only in Skills, when a base bullet misses it; the `Bullets` line in the snapshot `instructions` says when and how many. Do not inflate underlying support into unverified ownership.
- Never add filler, repeat a claim, or invent detail merely to fill the PDF.
- Keep exact unsupported employer tools out of skills and experience; use the truthful underlying transferable capability instead.
- Do not invent technologies, domains, metrics, ownership, seniority, or outcomes.
- Keep suggested unconfirmed bullets or metrics only in the hidden evidence map.
- Keep the base resume's length (PDF export checks its page count). A draft slightly over is reported as a warning, not an automatic rewrite loop.
- Preserve the canonical format exactly. Revise only skills-line content and experience-bullet content; never rewrite headers, contact details, employer metadata, education, section order, or formatting.
- The voice pass may simplify jargon, slogans, abstract language, and model-like phrasing. It must not change facts, scope, ownership, timeline, tools, metrics, outcomes, or evidence mappings.
- Use secondary-resume `contextText` only to locate relevant older history that selected structured evidence or LinkedIn corroborates. A secondary resume cannot independently support a public bullet, score, metric, or ownership claim and cannot override canonical protected fields.

Never place candidate identity, contact details, titles, dates, locations, education, or section structure in the bundle. After one explicit revision, run `sensei application:finalize <job-id> --review` (the pipeline skill's step 6 owns the one allowed retry), then stop.
