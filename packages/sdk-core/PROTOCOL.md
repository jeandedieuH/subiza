# Subiza End-User Client Protocol

**Normative specification for every customer-facing client SDK** — TypeScript
(`@subiza/core/client`), Dart (`subiza` on pub.dev), Kotlin (`xyz.subiza:sdk`),
and Swift (`Subiza`). When the server and this document disagree, the server is
wrong _or_ this document is stale — either way that is a bug to fix, never a
divergence to tolerate. Implementation comments across all SDKs reference
sections of this file (`PROTOCOL.md §n`).

Wire examples live in `contract/fixtures/*.json` and are consumed by the test
suites of all implementations.

---

## 1. Surfaces and lanes

Subiza has two independent end-user integration lanes:

- **Embed lane** (web only) — mounts the hosted widget via `loader.js`. Not
  covered here; see `src/embed-runtime.ts`.
- **Client lane** — the headless API this document specifies. Used by mobile
  SDKs and bespoke integrations.

All client-lane traffic goes to a single deployment base URL
(`apiUrl`, e.g. `https://api.subiza.xyz`) with no path prefix stripping:
REST under `/api/v1/`, realtime at `/ws/widget`.

## 2. Authentication model

One HMAC token format — `sw1` — authenticates every client-lane request,
acquired in one of two modes:

### 2.1 Mode A — self-service visitor session

The SDK mints tokens itself by calling `POST /api/v1/widget/init` (§4.1).
Visitor continuity is preserved by persisting the returned `anonymousToken`
in host-visible storage and re-sending it on subsequent inits; the server
merges the visitor into the same contact.

Identity fields (`userId` + `userHash`, `name`, `email`, `locale`,
`attributes`) may be included. `userHash` is the hex-encoded HMAC-SHA256 of
`userId` keyed with the workspace secret — computed by the _integrator's
backend_, never by the SDK.

### 2.2 Mode B — externally-minted token session

The host application supplies a `tokenProvider` callback returning tokens
minted by its own backend (see `@subiza/core/server` for the minting side).
No `/init` call is ever made in this mode; there is no storage usage either —
the provider owns freshness.

### 2.3 Token format

```
sw1.<base64url-json-payload>.<hmac-signature>
```

Payload claims: `workspaceId` (string), `contactId` (string, raw UUID),
`exp` (unix seconds), optional `anonymousToken` (string). Clients MUST NOT
verify the signature (the server does) but SHOULD decode the payload — in pure
platform code, no library — to schedule proactive renewal.

### 2.4 Token lifecycle (normative)

1. **Proactive renewal** is scheduled at ~90% of remaining TTL, with a minimum
   margin of 60 seconds (`renewalDelay = remaining - max(60s, remaining/10)`).
   Delays must be capped (TS: 7 days, at the `setTimeout` overflow boundary;
   other platforms: no cap needed but harmless).
2. **Renewal failure** retries forever with capped exponential backoff:
   `min(5min, 5s × 2^attempt)`. The token is still valid inside its margin, so
   transient network failure must never strand the session.
3. **Concurrent renewals are deduplicated** — one in-flight renewal shared by
   all callers.
4. **The 401 backstop**: any authenticated request that unexpectedly returns
   401 is retried exactly once after a forced renewal. No further retries.
5. If the realtime socket is closed with **code 1008**, the server actively
   rejected the token: the session must discard the current token and force a
   fresh mint before the next reconnect attempt, instead of looping on the
   dead one.

### 2.5 Transport of credentials

REST: `Authorization: Bearer <token>` header. Realtime: `token` query
parameter on the WebSocket URL. CSAT (§4.9) is the only endpoint with no
bearer token — it authenticates through the link token in the request body.

## 3. Errors

Non-2xx responses carry a JSON body `{ "error": "<message>" }` when produced
by the API itself; proxies/edges may produce other shapes. Implementations
must surface:

- **`SubizaApiError`** (name preserved across languages): `status` (int),
  `message`, raw `body` when available. `isUnauthorized` ⇔ `status == 401`.
- **`SubizaNetworkError`**: the request never completed (offline, DNS, TLS,
  aborted connection). Retrying is generally safe after connectivity returns.

HTTP error statuses must NEVER be conflated with transport failures.

## 4. REST endpoints

All JSON. Request bodies below are exact; unknown response fields must be
ignored (forward compatibility). Timestamps are ISO-8601 strings. Ids may be
prefixed public ids (`conv_…`, `cnt_…`, `evt_…`) or raw UUIDs depending on the
endpoint — treat all ids as opaque strings, never parse them.

### 4.1 `POST /api/v1/widget/init` — acquire session (Mode A only)

Request:

```json
{
  "workspaceId": "ws-or-uuid",
  "anonymousToken": "optional-stored-token",
  "userId": "optional",
  "userHash": "optional-64-char-hex",
  "name": "optional",
  "email": "optional",
  "locale": "optional",
  "attributes": { "optional": "object" }
}
```

Response 200 (fixture `init-response-returning.json`):

```json
{
  "sessionToken": "sw1.…",
  "anonymousToken": "…",
  "contactId": "cnt_…",
  "merged": false,
  "conversationId": "conv_… or null",
  "csatUrl": null,
  "supportOnline": true,
  "lastSeq": 42,
  "branding": {
    "workspaceName": "Acme",
    "brandColor": "#1D4ED8",
    "defaultLocale": "en",
    "logoUrl": null,
    "hidePoweredBy": false,
    "prechat": { "enabled": false }
  },
  "messages": ["… array of message objects, newest context for the current conversation …"]
}
```

Normative behaviors:

- Persist `anonymousToken` under the storage key
  `subiza:client:v1|<baseUrl>|<workspaceId>|anonymous-token`.
  Persistence failure (full disk, revoked access) must NEVER fail init.
- `lastSeq` seeds the realtime sync cursor (§5).
- `messages` seeds the conversation controller in follow mode, avoiding a
  redundant fetch on the hot path.

### 4.2 `GET /api/v1/client/conversations` — list conversations

Bearer-authed. Response 200:

```json
{ "conversations": [ { "id", "channel", "status", "priority", "subject",
  "lastEventAt", "lastEventPreview", "createdAt", "updatedAt" } ] }
```

### 4.3 `POST /api/v1/client/conversations` — create conversation

Bearer-authed. Request `{ subject?, bodyMarkdown, attachmentIds? }`.
Response: same shape as §4.4 send-message response.

### 4.4 `POST /api/v1/widget/messages` — send message

Bearer-authed. Request:

```json
{
  "conversationId": "optional — omit to create/continue the current one",
  "subject": "optional",
  "bodyMarkdown": "required-ish (see below)",
  "attachmentIds": ["max 5"],
  "replyToEventId": "optional",
  "interactiveSubmission": { "formId": "…", "values": {}, "sourceEventId": "optional" }
}
```

Server validation requires at least one of: non-empty `bodyMarkdown`,
non-empty `attachmentIds`, or `interactiveSubmission`. Response 201:

```json
{ "conversationId": "conv_…", "message": { "…message object…" } }
```

### 4.5 `GET /api/v1/client/conversations/{id}/messages` — list messages

Bearer-authed. Response `{ "messages": [ … ] }`. Messages are the complete
public timeline of the conversation (end users cannot delete messages — union
merge semantics are therefore safe, §6.3).

### 4.6 `POST /api/v1/widget/attachments` — upload attachment

Bearer-authed, `multipart/form-data` with a single `file` part. Response 201:

```json
{ "attachment": { "id", "filename", "mimeType", "sizeBytes", "url" } }
```

The returned `id` is then referenced in `attachmentIds` when sending.

### 4.7 `POST /api/v1/widget/mobile/devices` — register push device

Bearer-authed. Request:

```json
{
  "platform": "ios|android|web",
  "pushToken": "…",
  "appVersion": "optional",
  "locale": "optional",
  "timezone": "optional"
}
```

Response `{ "registered": true }`. The SDK binds the endpoint only; the host
app owns FCM/APNs token acquisition.

### 4.8 `POST /api/v1/widget/proactive/evaluate` — evaluate proactive triggers

Bearer-authed. Request:

```json
{ "pageUrl": "optional", "timeOnPageSeconds": 0, "events": [], "attributes": {} }
```

Response `{ "trigger": null }` or
`{ "trigger": { "id", "messageMarkdown", "delaySeconds", "oncePerContact" } }`.

### 4.9 `POST /api/v1/csat` — submit CSAT rating

**Unauthenticated** — the `token` in the body is the csat link token. Request
`{ "token", "score": 1-5, "comment": "optional" }`. Response
`{ "rating": { "id", "score" } }`.

## 5. Realtime protocol — `/ws/widget`

### 5.1 Connection

URL: `<apiUrl with http→ws>/ws/widget?token=<url-encoded-token>`. The token is
fetched fresh through the session's `getToken` before **every** connect
attempt, so reconnects never reuse an expiring token.

### 5.2 Client → server frames

| frame             | payload                                                       | when                      |
| ----------------- | ------------------------------------------------------------- | ------------------------- |
| `sync`            | `{ "type": "sync", "lastSeq": n }`                            | immediately on `open`     |
| `ping`            | `{ "type": "ping" }`                                          | every 25 s while open     |
| `presence.typing` | `{ "type": "presence.typing", "conversationId", "isTyping" }` | user typing state changes |
| `message.read`    | `{ "type": "message.read", "conversationId", "seqNum" }`      | read receipts             |

### 5.3 Server → client frames

| frame type               | consumer event     | payload notes                                                                                         |
| ------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------- |
| `timeline.event.created` | `message.created`  | `message` object; advances `lastSeq` to `max(lastSeq, message.seqNum)`                                |
| `sync.batch`             | `sync.batch`       | catch-up answering our sync; `events` array + `lastSeq`                                               |
| `sync.required`          | `sync.required`    | gap too large to diff-sync — MUST refetch over REST                                                   |
| `presence.typing`        | `typing`           | snapshot of typers: `[{ userId, name, actorType }]`                                                   |
| `message.read`           | `message.read`     | `conversationId`, `seqNum`, `readerType` (`agent`/`contact`), `readAt` — contact reads are not echoed |
| `presence.support`       | `support.presence` | `online` bool + `onlineAgents` count                                                                  |
| `error`                  | `error`            | `message` string                                                                                      |
| `pong`                   | —                  | ignored, no consumer value                                                                            |

Unknown frames and unparseable payloads must be ignored, never fatal.

### 5.4 Lifecycle (normative)

- **Lazy start**: the socket opens on first subscription, never at session
  construction.
- **Reconnect**: exponential backoff `min(15s, 500ms × 2^attempt)` plus random
  jitter up to 400 ms; `attempt` resets on successful `open`.
- **Close 1008** = token rejected → notify the session layer (§2.4.5), then
  still reconnect on the normal backoff schedule.
- A permanently `close()`d connection never reconnects.
- Runtimes without WebSocket support must stay permanently disconnected rather
  than crash — consumers observe `connected=false` and the controller's
  polling fallback (§6.6) covers them.

## 6. Conversation controller semantics

The controller is the headless chat state machine every chat UI binds to.
These behaviors are normative — they are what "feels right" means.

### 6.1 State

`{ conversationId, messages[], status: idle|loading|ready|error, error,
sending, typingActors[], connected, supportOnline }`. Consumption is a tiny
store pattern: `getState()` + `subscribe(listener)` — the listener fires
immediately with the current state, then on every change.

### 6.2 Binding modes

- **Follow mode** (`conversationId` omitted): binds the session's current
  conversation once `connect()` completes, including the init-payload message
  seed. The correct choice for single-conversation inboxes.
- **Pinned** (string): bound to that conversation.
- **Pinned-null**: no conversation yet; the first send creates one.

Controllers created before `connect()` finishes must resolve lazily — consumer
code never cares about construction ordering.

### 6.3 Message merging

Union-by-id, never replacement: realtime frames may deliver messages newer
than any REST snapshot in flight, and union semantics never lose them.
Ordering: by `seqNum`, with local echoes (pending/failed) always sorted after
server-confirmed messages.

### 6.4 Optimistic sends

1. Append a local echo immediately: `localState: pending`, stable `localId`,
   `seqNum` treated as +∞ for sorting, `attachments: []`.
2. **Sends are serialized** through a per-controller chain: before the first
   conversation exists, two concurrent sends would otherwise both POST without
   a `conversationId` and create two conversations. Retries reuse the chain.
3. On success the echo is replaced by the server-confirmed message (matched by
   `localId`, then union-merged).
4. On failure the echo is marked `localState: failed` and kept; consumers may
   `retryLocal(localId)` (re-sends original input exactly — attachments and
   reply context included) or `discardLocal(localId)`.
5. A completed send implies the user stopped typing (send `isTyping=false`).

### 6.5 Typing indicators

- **Outbound**: edge-triggered. First `setTyping(true)` sends immediately;
  silence for **3 s** auto-sends `false`. Calling `setTyping(true)` repeatedly
  within the window re-arms the timer without re-sending.
- **Inbound**: `presence.typing` frames are snapshots, not deltas. Only
  `agent`-actor typers are surfaced. Server-side TTL is ~6 s; a client-side
  safety timer clears typers after **7 s** without a frame. An arriving agent
  message also clears typing for that conversation.

### 6.6 Polling fallback

While the socket reports `connected=false` and a conversation is bound,
refresh the message list over REST every **5 s**. Polling stops the moment the
socket reconnects, and never runs when no conversation exists.

### 6.7 Read receipts

`markRead()` sends a `message.read` frame for the newest non-contact
(agent/ai/system) message when one is due. Dedupe: never re-send a `seqNum`
already sent. UIs call `markRead()` when the conversation becomes visible and
when new support messages arrive while visible.

Incoming `message.read` frames with `readerType=agent` mark the contact's own
messages up to `seqNum` as `deliveryStatus: read` with the frame's `readAt`.

### 6.8 Delivery indicators (UI-level normative)

| condition                                                 | rendering                         |
| --------------------------------------------------------- | --------------------------------- |
| `localState == pending`                                   | single faint tick / clock-ish `…` |
| `localState == failed`                                    | `!` affordance, retryable         |
| contact message, `deliveryStatus == read` or `readAt` set | double tick, emphasized           |
| contact message, `deliveryStatus == delivered`            | double tick, plain                |
| other contact messages                                    | single tick                       |
| non-contact messages                                      | none                              |

### 6.9 Teardown

`session.destroy()` cascades: closes the realtime connection permanently,
cancels renewal timers, destroys every controller created from it. `close()`
and `destroy()` must never throw.

## 7. Test fixtures

`contract/fixtures/` holds the canonical wire examples. Every implementation's
test suite must consume them through a mock HTTP/WebSocket server (never by
copy-paste into source) so that updating a fixture updates all SDKs at once.

| fixture                                          | captures                                         |
| ------------------------------------------------ | ------------------------------------------------ |
| `init-response-new-visitor.json`                 | §4.1, first visit, `conversationId: null`        |
| `init-response-returning.json`                   | §4.1, existing conversation with seeded messages |
| `send-message-response.json`                     | §4.4 201 response                                |
| `conversations-list.json`                        | §4.2 response                                    |
| `messages-list.json`                             | §4.5 response                                    |
| `attachment-upload-response.json`                | §4.6 201 response                                |
| `register-push-response.json`                    | §4.7 response                                    |
| `proactive-trigger.json` / `proactive-null.json` | §4.8 both branches                               |
| `csat-response.json`                             | §4.9 response                                    |
| `error-401.json`                                 | §3 error body                                    |
| `realtime-frames.json`                           | §5.3 one example per frame type                  |
