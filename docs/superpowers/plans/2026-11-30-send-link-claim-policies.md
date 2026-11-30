# Send-link entry point, claim policies & expiry — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make sender-initiated send links discoverable from "New link", let the sender set login/PIN claim policies and an expiry, enforce "require login" and "owner can't claim" server-side, and let new users register and land back on the link.

**Architecture:** Two nullable columns on `Link` + reuse of `expiresAt`; `POST /api/links/request` validates and persists them; `POST /:slug/claim` enforces; `GET /:slug` exposes policies (while unclaimed) and `viewerIsOwner`. Web: a chooser page at `/links/new`, extended `RequestLinkPage`, policy-aware `ClaimView`, and `returnTo` threaded through login ↔ register.

**Tech Stack:** Fastify + Prisma (Postgres) + vitest in `apps/api`; React + react-router + react-i18next + shadcn + vitest/RTL in `apps/web`; shared types in `packages/shared`.

**Spec:** `docs/superpowers/specs/2026-11-30-send-link-claim-policies-design.md` — read it first; this plan argues from it.

## Global Constraints

- Policy values: exactly `"hide" | "require"` or `null`. Column names `claimLoginPolicy`, `claimPinPolicy`. Shared type name `ClaimPolicy`.
- `claimLoginPolicy === "require"` together with a non-null `claimPinPolicy` → 400.
- `expiresInHours`: integer, 24 ≤ n ≤ 720, default 168 when omitted, `null` → 400. UI presets: 24 h / 7 d (default) / 30 d. No "never".
- Only "require login" and "owner can't claim" are server-enforced; UI copy must not present hide/require-PIN as guarantees.
- Owner-claim rejection: 403 `{ error: "You cannot activate your own link" }`, all unclaimed links, any policy.
- Require-login errors: 401 `{ error: "Log in to activate this link" }`, 403 `{ error: "This link must be activated with your account key" }`.
- Every new UI string exists in both `locales/en/*.json` and `locales/nb/*.json` (`pnpm lint:i18n` must pass).
- Follow existing patterns: Fastify JSON-schema bodies, `registerAndGetCookie` + `emailVerified: true` fixtures in API tests, `MemoryRouter` + stubbed `fetch` in web tests.

## Test environment

API tests need Postgres at `DATABASE_URL` from the repo `.env` (`localhost:5432`, db/user `e2eedrop`). If none is running, start a throwaway one with credentials from `.env`:
`docker run -d --name e2ee-drop-testdb -e POSTGRES_USER=… -e POSTGRES_PASSWORD=… -e POSTGRES_DB=e2eedrop -p 127.0.0.1:5432:5432 postgres:16`
then `pnpm --filter @e2ee-drop/db migrate:deploy`. Run API tests with `pnpm --filter @e2ee-drop/api test` (env from `.env` — export it if vitest doesn't load it: `set -a; . ./.env; set +a`). Web: `pnpm --filter @e2ee-drop/web test`.

## Review Focus

1. **Logged-in sender opening their own unclaimed link under "require login"** — must see the owner notice, never a working "Use my account" button (Task 3 API test + Task 8 UI test).
2. **Recipient logged in with a stale/other account under "require login"** (sends a key that isn't theirs, e.g. an old tab) — 403 with the specific message, link stays claimable (Task 3 test asserts a subsequent valid claim succeeds).
3. **New user registers from the claim view and confirms recovery code** — lands on `/receive/<slug>`, not on the bare "✓" terminal (Task 7 test).
4. **Expired send link** — claim returns 404, and the cleanup sweep removes it / scrubs its drops (Task 2 + Task 4 tests).
5. **"Require PIN" with an empty PIN** — anonymous claim button disabled; whitespace-only PIN counts as empty (Task 8 test).

---

### Task 1: Schema, migration, shared types

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (model `Link`)
- Create: `packages/db/prisma/migrations/<timestamp>_link_claim_policies/migration.sql` (via `prisma migrate dev --name link_claim_policies --create-only`, then apply)
- Modify: `packages/shared/src/api.ts`

**Interfaces:**
- Produces:
  - `Link.claimLoginPolicy String?`, `Link.claimPinPolicy String?` (comment per spec §4.2)
  - `export type ClaimPolicy = "hide" | "require";`
  - `CreateRequestLinkRequest` gains `claimLoginPolicy?: ClaimPolicy | null; claimPinPolicy?: ClaimPolicy | null; expiresInHours?: number;`
  - `LinkStatusResponse` gains `claimLoginPolicy: ClaimPolicy | null; claimPinPolicy: ClaimPolicy | null; viewerIsOwner: boolean;`

- [ ] **Step 1:** Add the two columns + migration (`ALTER TABLE "Link" ADD COLUMN "claimLoginPolicy" TEXT, ADD COLUMN "claimPinPolicy" TEXT;`). Run `pnpm --filter @e2ee-drop/db migrate:deploy && pnpm --filter @e2ee-drop/db generate`. Expected: migration applied, client regenerated.
- [ ] **Step 2:** Add the shared types above. Fix any compile errors from the new required `LinkStatusResponse` fields by populating them in `toLinkStatusResponse` with placeholders `null/null/false` (Task 3 fills them properly). Also fix web test fixtures (`CLAIMED_LINK_RESPONSE`, `UNCLAIMED_LINK_RESPONSE` in `ReceivePage.test.tsx`, and any other typed fixtures) by adding the three fields.
- [ ] **Step 3:** Run `pnpm -r exec tsc --noEmit -p .` (or each package's build/typecheck) and both test suites. Expected: green, no behavior change.
- [ ] **Step 4:** Commit `feat(db): claim policy columns + shared types`.

### Task 2: `POST /api/links/request` — policies + expiry

**Files:**
- Modify: `apps/api/src/routes/links.ts` (`/api/links/request` handler, ~L208-258)
- Test: `apps/api/src/routes/links.test.ts` (`describe("POST /api/links/request")`)

**Interfaces:**
- Consumes: Task 1 columns/types.
- Produces: request links persisted with `claimLoginPolicy`, `claimPinPolicy`, and non-null `expiresAt`.

- [ ] **Step 1: Write failing tests** (verified owner via existing fixture pattern):
  - `persists claim policies` — payload `{ claimLoginPolicy: "hide", claimPinPolicy: "require" }` → 200; DB row has both values.
  - `defaults expiry to 168 hours` — payload `{}` → `link.expiresAt` within ±60 s of `now + 168h`.
  - `honours expiresInHours` — `{ expiresInHours: 24 }` → `expiresAt ≈ now + 24h`.
  - `rejects expiresInHours out of range or null` — `23`, `721`, `1.5`, `null` → each 400.
  - `rejects require-login combined with a PIN policy` — `{ claimLoginPolicy: "require", claimPinPolicy: "hide" }` → 400.
  - `rejects unknown policy values` — `{ claimLoginPolicy: "maybe" }` → 400.
  - `clamps retention to expiry` — `{ expiresInHours: 24, retentionDays: 2 }` → 400 (resolveRetentionDays' "cannot exceed the link's own expiry").
  - `expired request link cannot be claimed` — create, then `prisma.link.update({ expiresAt: past })`, claim → 404.
- [ ] **Step 2:** Run `pnpm --filter @e2ee-drop/api test -- links.test.ts -t "POST /api/links/request"`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Fastify schema: `claimLoginPolicy`/`claimPinPolicy`: `{ type: ["string","null"], enum: ["hide","require",null] }`; `expiresInHours`: `{ type: "integer", minimum: 24, maximum: 720 }`. In the handler, check the require+PIN combination (400 `{ error: "PIN policy cannot be set when login is required" }`), compute `expiresAt = new Date(Date.now() + (expiresInHours ?? 168) * 3600_000)`, pass it to `resolveRetentionDays(retentionDays, expiresAt)` instead of `null`, and persist all three. Update the handler's leading comment (request links now always carry an expiry).
- [ ] **Step 4:** Run the whole API suite. Expected: PASS (existing request-link tests still pass with the 7-day default).
- [ ] **Step 5:** Commit `feat(api): claim policies and expiry on request links`.

### Task 3: Claim enforcement + status response fields

**Files:**
- Modify: `apps/api/src/routes/links.ts` (`/api/links/:slug/claim`, ~L266-303)
- Modify: `apps/api/src/lib/links.ts` (`toLinkStatusResponse`)
- Test: `apps/api/src/routes/links.test.ts` (`describe("POST /api/links/:slug/claim")`, plus `GET /api/links/:slug` cases)

**Interfaces:**
- Consumes: Task 1/2.
- Produces: `LinkStatusResponse.claimLoginPolicy/claimPinPolicy` = link values while `recipientPublicKey === null`, else `null`; `viewerIsOwner` = `userId != null && userId === link.ownerId`.

- [ ] **Step 1: Write failing tests:**
  - `owner cannot claim own link` — owner cookie claims with own `publicKey` → 403 `"You cannot activate your own link"`; then a stranger's anonymous claim → 200. Repeat under `claimLoginPolicy: "require"` (owner → 403).
  - `require login: anonymous claim → 401`; `require login: logged-in user with foreign key → 403` (message per Global Constraints) and the link stays claimable (a following valid claim → 200); `require login: logged-in non-owner with own publicKey → 200`.
  - `hide login: anonymous claim still allowed` → 200.
  - `GET exposes policies only while unclaimed` — before claim: values present; after claim: both `null`.
  - `GET reports viewerIsOwner` — owner cookie → `true`; anonymous → `false`; other user → `false`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** in the claim handler, after `isLinkInactive` and before the CAS: owner check (only when `link.recipientPublicKey === null` and `request.user?.id === link.ownerId`), then the require-login check comparing against the DB `User.publicKey` of `request.user`. Fill the three response fields in `toLinkStatusResponse` (replacing Task 1's placeholders), on every return branch.
- [ ] **Step 4:** Run full API suite. Expected: PASS. If an existing test claims a link with its owner's cookie, it was relying on the bug — change it to claim as a different user and note it in the commit message.
- [ ] **Step 5:** Commit `feat(api): enforce require-login and owner-claim rejection on /claim`.

### Task 4: Cleanup covers expired request links

**Files:**
- Modify: `apps/api/src/jobs/cleanup.ts` (expired-link sweep ~L25-50 and its header comment)
- Test: `apps/api/src/jobs/cleanup.test.ts`

- [ ] **Step 1: Write failing tests** in `describe("runCleanup")`:
  - `deletes an expired permanent request link with no drops` — `mode: "permanent"`, `recipientPublicKey: null`, `expiresAt: past`, owner via `createOwner` → row gone after `runCleanup()`.
  - `scrubs drops of an expired permanent request link` — same link with a complete drop → drop's `contentDeletedAt` set, `deleteObject` called with its `s3Key`.
  - `leaves a permanent link with expiresAt null untouched`.
- [ ] **Step 2:** Run `-t runCleanup`. Expected: first two FAIL.
- [ ] **Step 3:** Drop the `mode: "one-time"` filter from both expired-link queries (keep `expiresAt: { lt: now }`). Update comments to say "any link with an expiry".
- [ ] **Step 4:** Run the cleanup suite and full API suite. Expected: PASS.
- [ ] **Step 5:** Commit `fix(cleanup): sweep expired links of any mode`.

### Task 5: "New link" chooser + routing

**Files:**
- Create: `apps/web/src/components/NewLinkChooserPage.tsx`, `NewLinkChooserPage.test.tsx`
- Create: `apps/web/src/locales/{en,nb}/newLinkChooser.json`
- Modify: `apps/web/src/App.tsx` (routes)

**Interfaces:**
- Produces routes: `/links/new` → `NewLinkChooserPage`; `/links/new/receive` → `NewLinkPage`; `/links/new/send` → `RequestLinkPage`; `/links/request` → `<Navigate to="/links/new/send" replace />`.

- [ ] **Step 1: Write failing tests:** chooser renders two links — name matches `/receive files/i` with `href="/links/new/receive"`, `/send files/i` with `href="/links/new/send"`; and an App-level routing test (in the chooser test file with a `MemoryRouter initialEntries={["/links/request"]}` + the same `<Routes>` fragment, or in an existing App test if one exists) proving `/links/request` lands on the send form.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the page as two shadcn `Card`s each wrapping a `Link`, title + one-line description. Copy: en "Receive files" / "Get a link others can send files to you through." and "Send files to someone" / "Create a link for the recipient; you send once they're ready."; nb "Motta filer" / "Få en lenke andre kan sende filer til deg gjennom." and "Send filer til noen" / "Lag en lenke til mottakeren; du sender når de er klare." Register the bundle the same way `NewLinkPage.tsx` does (`i18n.addResourceBundle`). Update `App.tsx` routes. NavBar's "New link" keeps `/links/new` (no change).
- [ ] **Step 4:** Run web tests + `pnpm lint:i18n`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): new-link chooser for send vs receive links`.

### Task 6: Send-link form — policies + expiry

**Files:**
- Modify: `apps/web/src/components/RequestLinkPage.tsx`, `RequestLinkPage.test.tsx`
- Modify: `apps/web/src/locales/{en,nb}/requestLink.json`

**Interfaces:**
- Consumes: Task 1 `ClaimPolicy`, Task 2 request body fields.

- [ ] **Step 1: Write failing tests:**
  - `sends defaults` — submit untouched form → fetch body has `claimLoginPolicy: null, claimPinPolicy: null, expiresInHours: 168`.
  - `sends chosen policies and expiry` — pick "Hide login option", "Require PIN", "30 days" → body has `"hide"`, `"require"`, `720`.
  - `require login disables and resets PIN control` — choose "Require PIN", then "Require login" → PIN radios disabled, body sends `claimPinPolicy: null`.
  - `retention max follows expiry` — with "24 hours" selected the retention input has `max="1"`; with 7 days `max="7"` (min of `floor(hours/24)` and 7, the documented `DROP_RETENTION_DAYS_MAX` default — reuse the file's existing placeholder-constant comment style for this hardcoded 7).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement two radio groups (use the shadcn `RadioGroup` if present in `components/ui`, otherwise native radios inside a `fieldset` with `legend`) with labels en: "Recipient login" — "Let recipient choose" / "Hide login option" / "Require login"; "PIN for the recipient's local key" — "Let recipient choose" / "Hide PIN" / "Require PIN"; hint under PIN when disabled: "PIN only applies when the recipient doesn't log in." One helper line: "Only “Require login” is enforced by the server; the other options change what the recipient sees." An "Expires after" select: 24 hours / 7 days / 30 days. Matching nb copy. Clamp the current retention value if it exceeds the new max.
- [ ] **Step 4:** Run web tests + `pnpm lint:i18n`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): claim policies and expiry on send-link form`.

### Task 7: `returnTo` through login ↔ register

**Files:**
- Create: `apps/web/src/lib/returnTo.ts` (+ `returnTo.test.ts`)
- Modify: `apps/web/src/components/LoginPage.tsx`, `RegisterPage.tsx`, their tests
- Modify: `apps/web/src/locales/{en,nb}/auth.json`

**Interfaces:**
- Produces: `export function safeReturnTo(value: unknown): string | null` — returns `value` only if it is a string starting with `/` and not `//` or `/\`; else `null`.
- `RegisterPage` reads `state.returnTo` exactly like `LoginPage` does.

- [ ] **Step 1: Write failing tests:**
  - `safeReturnTo`: `"/receive/abc"` → same; `"//evil.com"`, `"/\\evil.com"`, `"https://evil.com"`, `42`, `undefined` → `null`.
  - LoginPage: rendered with `state: { returnTo: "/receive/abc" }` shows a "Create account" link whose navigation carries the same state (assert by rendering `Routes` with a `/register` route that prints `location.state.returnTo`).
  - RegisterPage: with `returnTo` state, after successful register (mock `register` from `useAuth` as existing tests do) and clicking the recovery-confirm button → navigated to `/receive/abc`. Without `returnTo` → existing "✓" terminal unchanged. Also has a "Log in" link that forwards `returnTo`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; use `safeReturnTo` in both pages (LoginPage's existing read included). Copy: en "Don't have an account? Create one" / "Already have an account? Log in"; nb "Har du ikke konto? Opprett en" / "Har du konto? Logg inn".
- [ ] **Step 4:** Run web tests + `pnpm lint:i18n`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): carry returnTo through register and login`.

### Task 8: Policy-aware `ClaimView`

**Files:**
- Modify: `apps/web/src/components/ReceivePage.tsx` (`ClaimView` ~L620-740 and its call site ~L458)
- Modify: `apps/web/src/components/ReceivePage.test.tsx` (`describe("ReceivePage — claim flow")`)
- Modify: `apps/web/src/locales/{en,nb}/receive.json`

**Interfaces:**
- Consumes: `LinkStatusResponse.claimLoginPolicy/claimPinPolicy/viewerIsOwner` (Task 1/3); `/register` accepting `state.returnTo` (Task 7).
- `ClaimView` gains prop `link: LinkStatusResponse`.

- [ ] **Step 1: Write failing tests** (fixture `UNCLAIMED_LINK_RESPONSE` spread with overrides; logged-in vs logged-out via the file's existing auth mocking):
  - `viewerIsOwner: true` → text matches `/this is your own send link/i`, link to `/send/<slug>`, no claim buttons.
  - login policy `null`, logged out → "Log in" and "Create account" links (both with `returnTo` state) + anonymous section.
  - `"hide"`, logged in → no "Use my account" button; anonymous section present.
  - `"require"`, logged out → "Log in" + "Create account", explanation text, no anonymous section.
  - `"require"`, logged in → only "Use my account".
  - PIN `"hide"` → no PIN input; claim body sent and `saveLink` called without a PIN.
  - PIN `"require"` → anonymous claim button disabled while PIN is empty or whitespace, enabled after typing `1234`.
  - claim response 401/403 under `"require"` → specific error text (en: "You need to be logged in with your own account to activate this link."), not the generic `claimFailed`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per spec §4.5's two tables; pass `link` from the call site. Keep the existing `isLocalStorageWritable` guard and `claimWithAccount`/`claimAnonymously` logic unchanged apart from the policy gating. nb copy for the owner notice: "Dette er din egen send-lenke – del den med mottakeren." / en "This is your own send link — share it with the recipient."; require-login explanation en "The sender has asked you to log in or create an account to receive this." / nb "Avsenderen har bedt deg logge inn eller opprette konto for å motta dette."
- [ ] **Step 4:** Run web tests, `pnpm lint:i18n`, web lint. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): claim view honours sender policies`.

### Task 9: Docs + full verification

**Files:**
- Modify: `docs/STATUS.md` (short section: what shipped, §4.6 deferred, issues #10/#11), `scripts/verify-e2e.mjs` only if its sender-initiated scenario claims with the owner (then switch it to a second account) — otherwise untouched.

- [ ] **Step 1:** Run `pnpm -r test`, `pnpm lint`, `pnpm lint:i18n`, and each package's typecheck/build (`pnpm --filter @e2ee-drop/api build`, `pnpm --filter @e2ee-drop/web build`). Expected: all green; paste the summary lines in the commit body.
- [ ] **Step 2:** Update STATUS.md; commit `docs: status for send-link claim policies`.
