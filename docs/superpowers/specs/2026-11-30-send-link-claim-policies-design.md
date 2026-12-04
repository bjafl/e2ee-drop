# Send links: discoverable entry point + claim policies

Date: 2026-11-30
Status: draft (pending approval)
Builds on: `2026-09-26-e2ee-send-receive-flow-design.md` §4.1–4.2 (sender-initiated request links)

## 1. Intent

Streamline sending a file when only the **sender** knows the service. The sender starts a
"send session" by creating a link and sharing it with the recipient. The recipient opens it and
activates (claims) it — either by logging in (account key) or by staying in a local browser
session (fresh local keypair, private key in `localStorage`, optionally PIN-wrapped). The public
key goes to the server, the sender's page is told the recipient is ready, and the file can be
sent.

Almost all of this exists already (`POST /api/links/request`, `RequestLinkPage`, `ClaimView` in
`ReceivePage.tsx`, `POST /api/links/:slug/claim`, the `link-claimed` SSE event on
`UploadPage`). Two things are missing:

1. **Discoverability.** `/links/request` is routed in `App.tsx` but nothing links to it; the
   nav's "New link" only goes to `/links/new` (receive link). Users cannot find the send flow.
2. **Sender-chosen claim policies.** The sender cannot shape what the recipient is offered at
   claim time (e.g. hide the login option for a recipient who will never have an account).

## 2. Goals / non-goals / anti-goals

**Goals**
- "New link" lets the user choose between *receiving files* and *sending files to someone*.
- The send-link form gets two policy settings, each a three-way choice:
  - **Login:** none (default) / hide login / require login
  - **PIN:** none (default) / hide PIN / require PIN
- `ClaimView` honours the policies.
- "Require login" is enforced server-side, and works for recipients **without an account yet**
  (they can register from the claim view and land back on the link — §4.7).
- The sender can never claim their own send link (§4.3).
- The sender can choose when the send link expires (§4.8).

**Non-goals**
- No per-session keypair for logged-in recipients. Decided: the account key is used as today
  (`claimWithAccount`). Wrapping a per-session key with the account key would add no protection
  (account key compromise unlocks every wrapped session key); the only gain — senders can't link
  two sessions to the same account by public key — is moot since a logged-in recipient is shown
  with an identity badge anyway.
- No anonymous senders. Creating a send link still requires a logged-in, email-verified account
  (quota accounting keys off `Link.ownerId`; unchanged).
- No claim notifications beyond the existing SSE event.
- No editing policies after creation.

**Anti-goals**
- The UI must not present "hide …" or "require PIN" as security guarantees. Only "require login"
  is a server-enforced property; the rest are UX choices (see §5).

## 3. Approaches considered

**Entry point**
- **A (chosen):** `/links/new` becomes a chooser step with two cards — "Receive files" and "Send
  files to someone" — each routing to its existing form. Clear, minimal code, keeps two forms
  with different fields separate.
- B: a toggle at the top of one combined form swapping fields. One click fewer, but a cluttered
  form with fields appearing/disappearing.
- C: "New link" in the nav becomes a dropdown. Fast for regulars, easy to miss on mobile.

**Policy storage**
- **A (chosen):** two nullable string columns on `Link`, validated as enums in API schema and
  typed in `packages/shared`, matching how other link fields are modelled.
- B: one JSON `claimPrefs` column. Easier to extend, but untyped in the DB and against the
  schema's existing pattern.

## 4. Design

### 4.1 Routing / entry point

| Route | Component | Notes |
| --- | --- | --- |
| `/links/new` | **new** `NewLinkChooserPage` | Two cards; requires login like the forms behind it |
| `/links/new/receive` | `NewLinkPage` (moved) | unchanged content |
| `/links/new/send` | `RequestLinkPage` (moved) | + policy fields (§4.3) |
| `/links/request` | redirect → `/links/new/send` | keep old URL working |

Nav "New link" keeps pointing at `/links/new`. Any other in-app links to `/links/new` that mean
"create a receive link" (dashboard empty states etc.) should point at `/links/new/receive`
directly — builder to grep and decide per call site.

Copy (nb / en) in the existing i18n bundle style; suggested card titles: "Motta filer" /
"Receive files" and "Send filer til noen" / "Send files to someone", each with a one-line
explanation.

### 4.2 Data model

```prisma
model Link {
  // ...
  // Sender-chosen claim policies for sender-initiated request links
  // (spec 2026-11-30-send-link-claim-policies-design.md). null = no policy.
  // "hide" is a UI-only hint; claimLoginPolicy "require" is enforced by POST /:slug/claim.
  claimLoginPolicy String?   // null | "hide" | "require"
  claimPinPolicy   String?   // null | "hide" | "require"
}
```

New migration; existing rows stay `null` (= current behaviour). Only meaningful on request
links (`POST /api/links/request`); other creation routes never set them.

`packages/shared`: `export type ClaimPolicy = "hide" | "require";`

### 4.3 API

**`POST /api/links/request`** — body gains optional `claimLoginPolicy` / `claimPinPolicy`
(`enum: ["hide", "require", null]` in the Fastify schema). Reject with 400 when
`claimLoginPolicy === "require"` and `claimPinPolicy !== null` (PIN only applies to a local key,
which "require login" rules out). Persist both.

**`GET /api/links/:slug`** (`LinkStatusResponse`) — add
`claimLoginPolicy: ClaimPolicy | null` and `claimPinPolicy: ClaimPolicy | null`, so `ClaimView`
can render accordingly. Expose them only while the link is unclaimed (null otherwise) — nothing
needs them after claim. These are not sensitive, but there's no reason to leak sender
preferences past their use.

**`POST /api/links/:slug/claim`** — when `link.claimLoginPolicy === "require"`:
- no authenticated user → 401 `{ error: "Log in to activate this link" }`
- `recipientPublicKey !== user.publicKey` (DB value) → 403
  `{ error: "This link must be activated with your account key" }`

These checks happen before the CAS. No other policy is checked server-side.

**Owner may not claim (all request links, regardless of policy).** When the authenticated caller
is `link.ownerId`, reject with 403 `{ error: "You cannot activate your own link" }` before the
CAS. Today nothing stops this, and since there is no unclaim path one stray click on
"Use my account" by a sender checking their own link would permanently break the send session.
Applies only to unclaimed request links (recipient-initiated links always carry a key already,
so the CAS rejects them anyway).

`LinkStatusResponse` also gains `viewerIsOwner: boolean` (server-computed: authenticated caller
=== `link.ownerId`), so `ClaimView` can render the owner state (§4.5) without knowing the owner's
identity. `ClaimView` today only receives `slug`; it gets the `LinkStatusResponse` passed in.

### 4.4 Send-link form (`RequestLinkPage`)

Two new controls, each a three-way radio/segmented control:
- **Recipient login:** "Let recipient choose" (default) / "Hide login option" / "Require login"
- **PIN for local key:** "Let recipient choose" (default) / "Hide PIN" / "Require PIN"

When "Require login" is selected the PIN control is disabled and reset to the default, with a
short hint ("PIN only applies when the recipient doesn't log in").

Helper text, stated honestly: "Hide" options and "Require PIN" change what the recipient sees;
only "Require login" is enforced by the server. Keep it to one short line, not a warning box.

### 4.5 Claim view (`ClaimView` in `ReceivePage.tsx`)

| Login policy | Logged-in visitor | Logged-out visitor |
| --- | --- | --- |
| none | today: "Use my account" + anonymous section | today: login link + anonymous section |
| hide | anonymous section only | anonymous section only |
| require | "Use my account" only | "Log in" and "Create account" (both carrying `returnTo`, §4.7), plus a one-line explanation |

For the "none" policy the logged-out branch also gains the "Create account" link, for the same
reason (cheap once §4.7 exists).

**Owner visiting their own unclaimed link** (logged in as `link.ownerId`): no claim buttons at
all; instead a notice "This is your own send link — share it with the recipient", with the link
to `/send/:slug`. This precedes the policy matrix.

| PIN policy (anonymous section only) | Behaviour |
| --- | --- |
| none | today: optional PIN field |
| hide | no PIN field; claims without PIN |
| require | PIN field shown as required; claim button disabled until non-empty |

Error handling: a 401/403 from claim under "require login" (e.g. stale page, logged out in
another tab) shows a specific message rather than the generic `claimFailed`.

### 4.6 Sender's view

The created-link confirmation on `RequestLinkPage` and the dashboard's link summary should show
the chosen policies in plain words (e.g. "Recipient must log in"). Optional for the first
iteration — builder's call whether it fits cheaply (`LinkSummary` would need the two fields).

### 4.7 Register → back to the link

Today a new user has no path back: `LoginPage` honours `state.returnTo` but has no link to
register; `RegisterPage` takes no `returnTo` and ends at the recovery-code screen with nowhere
to go. Changes:

- `ClaimView`'s "Create account" navigates to `/register` with `state: { returnTo }`.
- `LoginPage` gets a "Create account" link that forwards its own `returnTo` (and `RegisterPage`
  a "Log in" link forwarding it back), so switching between the two keeps the target.
- `RegisterPage` keeps `returnTo` through the recovery-code step; after the recovery code is
  confirmed it navigates to `returnTo` (replace) when present, otherwise current behaviour.
- `returnTo` must be an in-app path (starts with `/`, not `//`) — reuse whatever `LoginPage`
  already does, or add that check there too if it is missing (open-redirect guard).

Email verification is not required to log in or to claim, so the recipient can claim right
after registering. (Verification is only required to *create* links.)

### 4.8 Expiry for send links

Today a request link is created with `mode: "permanent"` and `expiresAt: null` — it never
expires. The send-link form gets an **"Expires"** select:
`24 hours / 7 days (default) / 30 days`. There is deliberately no "Never": no link may live
indefinitely (see issue #11).

- API: `POST /api/links/request` accepts `expiresInHours: integer` (omitted = 168, i.e. 7 days;
  allowed: 24 ≤ n ≤ 720; null rejected). The 24 h floor exists because `resolveRetentionDays`
  floors the expiry window to whole days: a sub-day expiry would resolve retention to 0 days. Server computes `expiresAt`, which is therefore always set
  for new request links. Store as today's `expiresAt` column.
- Retention: pass that `expiresAt` into `resolveRetentionDays` (as `/custom` does for one-time
  links), so drop retention can't outlive the link; the form's retention max follows the chosen
  expiry.
- Behaviour when expired: existing `isLinkInactive` already treats `expiresAt < now` as
  inactive (404 on GET/claim/upload) — no new logic for that.
- **Cleanup gap to close:** `jobs/cleanup.ts`'s expired-link sweep filters on
  `mode: "one-time"`, so an expired *permanent* request link would neither be deleted (if empty)
  nor have its drops scrubbed. Widen both queries to "any link with `expiresAt < now`" (custom
  permanent links always have `expiresAt: null`, so they're unaffected). Add cleanup tests for an
  expired request link with and without drops.
- Receive links are out of scope: their expiry stays as today (fixed `LINK_EXPIRY_HOURS` for
  one-time, none for permanent) — tracked in issue #10.

## 5. Security notes

- **Require login** is a real guarantee: the link can only ever hold a key that belongs to an
  authenticated account, so the recipient has an account identity behind the key (the badge's
  existing verification signals apply unchanged).
- **Hide login / hide PIN / require PIN** are UI-only. A modified client or a direct API call
  can bypass them. For PIN this is harmless: the PIN only protects the recipient's own local key
  from other users of the same browser; bypassing it only weakens the recipient's own protection.
- Policies are set by the link owner and are not secret; returning them on the unauthenticated
  `GET /:slug` while unclaimed is fine.

## 6. Testing

- API: request-link creation persists policies; 400 on `require` + PIN policy; 400 on invalid
  enum values; claim under `require` → 401 anonymous, 403 wrong key, 200 with own key; claim
  under `hide`/null unchanged; `GET /:slug` exposes policies only while unclaimed; owner claim
  → 403 under every policy; `expiresInHours` validation and computed `expiresAt`; retention
  clamped to expiry; expired request link → 404 on claim.
- Cleanup: expired request link without drops is deleted; with drops, content is scrubbed.
- Web (auth): `returnTo` survives login ↔ register switching and the recovery-code step;
  non-path `returnTo` values are ignored.
- Web: chooser routes to both forms; `/links/request` redirects; `RequestLinkPage` disables PIN
  control under "require login" and sends the fields; `ClaimView` renders each matrix cell in
  §4.5; required PIN blocks the claim button.
- Migration applies cleanly on existing data (all nulls).

## 7. Calls made by the spec author (confirm or change)

- Owner-claim rejection applies to all request links, not only "require login".
- Expiry presets and default (7 days); 24-hour floor (see §4.8); 30-day ceiling; no "Never" option (issue #11's principle).
- Pre-existing request links with `expiresAt: null` are left as-is (no backfill); issue #11 covers them.
- Expiry is per send link only; receive links unchanged.
- "Create account" link also shown on the "none" login policy, not only "require".

## 8. Left to the builder

- Exact component for the three-way controls (radio group vs segmented buttons) — follow
  whatever shadcn components the app already uses.
- Exact copy wording (nb + en), within the honesty constraint in §4.4.
- §4.6 (showing policies on the sender's side) is deferred out of this iteration (plan author's call).
- Which existing `/links/new` call sites should move to `/links/new/receive`.
