# WiseCode Exam Mode API

Exam mode (`APP_MODE=exam`) turns one host computer into a LAN-only coding-exam server. This document is
the complete contract for the exam frontend. Everything lives under `/api/exam`. The frontend is served
from the same origin as the API (the backend serves `frontend/dist`), so requests are same-origin and cookies
just work (`withCredentials` is harmless).

Setup and operations: see [exam-setup.md](./exam-setup.md).

### Two ways to run exams

| | Integrated (default) | LAN exam host |
|---|---|---|
| How | Normal WiseCode deployment. Exams are switched on unless `EXAM_ENABLED=false`. | `APP_MODE=exam` with `docker-compose.exam.yml`. |
| Student URL | `/exam` (the **Exam** tab in the mode switcher). Students verify with roll number + access code. | `/` (the whole site is the exam). |
| Host URL | `/host` (also linked from Admin → Exams). | `/host` |
| `GET /api/exam/config` | `{ "mode": "online", "exams": true, … }` | `{ "mode": "exam", … }` |
| Network rule default | Any address (`0.0.0.0/0`). Set `EXAM_ALLOWED_CIDRS` to restrict to a campus network. | Private ranges only. |
| One student per computer | Off by default (campus NAT). | On. |
| AI tutor, videos, feed, discover | Available outside the exam screens. | Disabled. |
| Exam cookie `SameSite` | Follows `COOKIE_SAMESITE` (use `none` when frontend and API are on different sites). | `Strict`. |

Everything below applies to both.

---

## 1. Conventions

- JSON request and response bodies (`Content-Type: application/json`), except the CSV download.
- Timestamps are ISO-8601 UTC strings. `null` means "not set".
- Ids are 24-character hex strings (MongoDB ObjectIds).
- **Errors** from exam endpoints always look like this:

  ```json
  { "code": "EXAM_PAUSED", "message": "The exam is paused by the invigilator." }
  ```

  `message` is safe to show to the user. Some errors add fields (documented where they occur), such as
  `errors` (array of strings or row objects), `retryAfter` (seconds), `status`, or `summary`.
  Branch on `code`, never on `message`.
- **Auth failures on host routes** come from the shared admin middleware and have no `code`:
  `401 {"message":"Not signed in"}` (or another message), `403 {"message":"Admin access required"}`.
  Treat any 401 on a host route as "go to the admin login".
- Clocks: never trust the browser clock for exam time. Compute `offset = Date.parse(serverTime) - Date.now()`
  from any response that contains `serverTime`, and count down to `deadline` using `Date.now() + offset`.
  While the exam is paused, show `remainingMs` frozen.

### 1.1 Who can call what

| Caller | How they authenticate | Network rule |
|---|---|---|
| Student (candidate) | `exam_token` cookie (httpOnly, `SameSite=Strict`, path `/api/exam`), set by `POST /session/login` | Client IP must be inside `EXAM_ALLOWED_CIDRS` (default: private ranges). Otherwise `403 NETWORK_NOT_ALLOWED`. |
| Host (admin) | Normal WiseCode admin login: `POST /api/user/login` sets the `token` cookie. User must have role `admin`. | If `EXAM_HOST_CIDRS` is set, the IP must be inside it. Otherwise `403 HOST_NETWORK_NOT_ALLOWED`. |

Admin login (existing endpoint, unchanged):
`POST /api/user/login` `{ "emailId": "host@college.edu", "password": "..." }` gives `200 { user, message }`.
`GET /api/user/check` returns the signed-in user. `POST /api/user/logout` signs out.
Self-registration (`POST /api/user/register`) returns `403` in exam mode.

### 1.2 Features disabled in exam mode

`/api/ai/*`, `/api/video/*` and `/api/feed/*` return
`404 {"code":"DISABLED_IN_EXAM_MODE","message":"This feature is not available in exam mode."}`.
The voice WebSocket `/api/ai/live` returns 404. Hide AI tutor, editorial videos and the feed in exam mode.

---

## 2. Enums

### Exam status (`exam.status`)

| Value | Meaning | Allowed host actions |
|---|---|---|
| `draft` | Being set up. Fully editable. Students cannot sign in. | edit, delete, import candidates, open |
| `open` | Lobby. Locked for editing. Students can sign in and wait. | unpublish (only if nobody signed in), start, end, import (merge) |
| `running` | Exam in progress. | pause, extend, end, import (merge) |
| `paused` | Time frozen. Students cannot save, run or submit. | resume, extend, end |
| `ended` | Finished. Read-only. | results, plagiarism |

Transitions: `draft → open → running ⇄ paused → ended`, plus `open → draft` (unpublish) and `open → ended`.
An exam also ends by itself (`endReason: "time_up"`) once every candidate's deadline has passed.

### Attempt status (one per candidate)

| Value | Meaning |
|---|---|
| `not_logged_in` | Monitor and results only: the candidate has never signed in (no attempt exists). |
| `not_started` | Signed in, waiting in the lobby, or hasn't pressed Begin yet. Questions are not revealed. |
| `in_progress` | Working. Questions, drafts, run and submit are available. |
| `finished` | Done. See `finishReason`. |

### `finishReason`

`student` (pressed Finish), `time_up` (deadline passed), `host_ended` (host ended the exam).

### Group `mode`

`fixed` gives every listed problem, in a shuffled order per candidate. `random` gives `counts.easy`,
`counts.medium` and `counts.hard` problems drawn from `problemIds`, also shuffled. Assignment happens at the
candidate's first sign-in and never changes afterwards.

### Languages

`c++`, `java`, `javascript`. Input aliases `cpp`, `C++`, `Java` and `JavaScript` are accepted and normalised.

### Submission `status`

`pending` (being judged), `accepted` (all hidden tests passed), `wrong` (at least one wrong answer),
`error` (compile/runtime error/time limit on some test, or the runner was unavailable; see `runnerError`).

### Submission `kind`

`manual` (student pressed Submit), `auto` (latest draft auto-submitted when the attempt finished).

### Proctor event types

Client events (sent by the browser to `POST /attempt/events`):

| Type | When to send it |
|---|---|
| `window_blur` | The window loses focus (`window` `blur`). |
| `tab_hidden` | `document.visibilityState` becomes `hidden`. |
| `fullscreen_exit` | Fullscreen is exited (`fullscreenchange` with no `fullscreenElement`). |
| `paste_blocked` | A paste was blocked (editor, keyboard shortcut, drop). |
| `copy` | The student copied text. |
| `context_menu` | Right-click was blocked. |
| `devtools_suspected` | The devtools detection heuristic fired. |
| `reconnect` | The client got its connection back after being offline. |

Server events (recorded automatically, shown in the host timeline):

| Type | Meaning |
|---|---|
| `ip_change_rejected` | Someone tried to use this candidate's seat from another computer (sign-in or copied cookie). |
| `ip_conflict_rejected` | This candidate tried to sign in on a computer another candidate is already using. |
| `relogin` | The candidate signed in again (for example after a refresh or crash). |
| `binding_reset` | The host reset the candidate's seat binding. |
| `reopened` | The attempt was reopened because the host extended time after it timed out. |

A candidate is **flagged** when `eventTotal >= EXAM_FLAG_EVENTS` (default 3), or when they have any
`ip_change_rejected`, `ip_conflict_rejected` or `devtools_suspected` event.

### Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Bad input. Host validation errors include `errors: string[]`. |
| `NETWORK_NOT_ALLOWED` | 403 | Student device is outside the exam network. |
| `HOST_NETWORK_NOT_ALLOWED` | 403 | Host dashboard used from a disallowed address. |
| `INVALID_CREDENTIALS` | 401 | Wrong roll number or access code, or the exam is not open, running or paused. |
| `TOO_MANY_ATTEMPTS` | 429 | Too many failed sign-ins (30 per IP or 10 per roll number per 5 minutes). Has `retryAfter` and a `Retry-After` header. |
| `IP_MISMATCH` | 403 | This seat is locked to another computer. The host must reset the binding. |
| `IP_IN_USE` | 403 | Another candidate is already signed in on this computer. |
| `GROUP_NOT_FOUND` | 409 | The candidate's group is missing from the exam. |
| `POOL_INVALID` | 409 | Questions could not be assigned (the pool is too small). |
| `NOT_SIGNED_IN` | 401 | No student session cookie. |
| `SESSION_EXPIRED` | 401 | Token invalid or expired. |
| `SESSION_REPLACED` | 401 | The candidate signed in elsewhere, or the host reset the seat. Go to sign-in. |
| `EXAM_NOT_STARTED` | 409 | The exam isn't running yet. |
| `EXAM_PAUSED` | 423 | The exam is paused. |
| `EXAM_ENDED` | 409 | The exam has ended. |
| `ATTEMPT_NOT_STARTED` | 409 | Call `/attempt/begin` first. |
| `ATTEMPT_FINISHED` | 409 | The candidate already finished. |
| `TIME_UP` | 409 | The candidate's time is over. |
| `QUESTION_NOT_FOUND` | 404 | That problem isn't one of this candidate's questions. |
| `LANGUAGE_NOT_ALLOWED` | 400 | Language not in `allowedLanguages`. |
| `CODE_TOO_LONG` | 413 | Code longer than 100,000 characters. |
| `NO_SAMPLE_TESTS` | 422 | The question has no visible tests to run. |
| `JUDGE_BUSY` | 429 | This candidate already has a run or submit in progress. Wait for it to finish. |
| `SUBMISSION_LIMIT` | 429 | Manual submission limit reached for this question (`EXAM_MAX_SUBMISSIONS_PER_QUESTION`, default 25). |
| `JUDGE_QUEUE_FULL` | 503 | The judge queue is full. Retry after a few seconds. |
| `RUNNER_UNAVAILABLE` | 502 | Judge0 failed. The submission isn't counted. Retry. |
| `QUESTION_UNAVAILABLE` | 422 | The problem was removed from the bank. |
| `EXAM_NOT_FOUND`, `CANDIDATE_NOT_FOUND`, `ATTEMPT_NOT_FOUND`, `REPORT_NOT_FOUND` | 404 | Not found. |
| `INVALID_STATUS` | 409 | Action not allowed in the current exam status. Has `status`. |
| `EXAM_NOT_READY` | 422 | `open` failed validation. Has `errors: string[]`. |
| `HAS_ATTEMPTS` | 409 | Not allowed once candidates have signed in. |
| `NOT_LOGGED_IN` | 409 | Per-candidate extension before the candidate's first sign-in. |
| `IMPORT_INVALID` | 422 | CSV has bad rows. Nothing was imported. Has `summary` and `errors`. |
| `INTERNAL` | 500 | Unexpected server error. |

---

## 3. Client timing

| What | Interval | Notes |
|---|---|---|
| Student heartbeat `POST /attempt/heartbeat` | `heartbeatIntervalMs` (default 10,000 ms) | Also send it immediately on focus, blur, fullscreen change and question switch. Its response is the clock and status source of truth. |
| Disconnected after | `disconnectAfterMs` (default 30,000 ms) without a heartbeat | The monitor shows `connected: false`. |
| Draft autosave `PUT /attempt/draft` | Every 3–5 s while the code changes (debounced), and on question or language switch | Keep a `localStorage` copy. Retry after reconnecting. |
| Proctor events `POST /attempt/events` | Batch, flush every ~5 s or at 20 events | At most 50 per request. Queue offline and send later. |
| Host monitor | WebSocket `/api/exam/live` | On `refresh` messages or a reconnect, refetch `GET /exams/:id/monitor`. Fallback: poll the snapshot every 5 s. |
| Host results while `judgingPending > 0` | Poll every 3–5 s | Auto-submissions are judged in the background after finish or time-up. |

`GET /api/exam/config` returns `heartbeatIntervalMs` and `disconnectAfterMs`, so don't hard-code them.

---

## 4. Public

### `GET /api/exam/config`

No auth. Available in both modes, so the frontend can detect exam mode at startup.

Online mode:

```json
{ "mode": "online", "serverTime": "2026-11-28T09:00:00.000Z" }
```

Exam mode:

```json
{
  "mode": "exam",
  "serverTime": "2026-11-28T09:00:00.000Z",
  "lanUrls": ["http://192.168.1.10"],
  "clientIp": "192.168.1.57",
  "clientAllowed": true,
  "heartbeatIntervalMs": 10000,
  "disconnectAfterMs": 30000,
  "maxCodeLength": 100000,
  "maxSubmissionsPerQuestion": 25,
  "languages": ["c++", "java", "javascript"]
}
```

`lanUrls` are the addresses students should type (use them for the projector view and the QR code).
`clientAllowed: false` means this device is outside the exam network, so show that message before the
login form.

---

## 5. Student endpoints

All of these need the device to be on the exam network. Everything except `POST /session/login` also needs
the `exam_token` cookie.

### 5.1 `POST /api/exam/session/login`

```json
{ "rollNumber": "21cs001", "accessCode": "k7m2qp" }
```

Both values are case-insensitive. Response `200`:

```json
{
  "candidate": { "rollNumber": "21CS001", "name": "Asha Rao", "group": "A" },
  "exam": { "id": "6b0b...", "title": "DSA Mid-sem", "status": "open" },
  "attempt": { "status": "not_started" }
}
```

What happens on sign-in:
- The first sign-in creates the attempt and assigns the questions.
- The attempt is bound to the client IP. Later sign-ins from another IP fail with `IP_MISMATCH`.
- With `EXAM_ONE_CANDIDATE_PER_IP=true` (the default), a computer already bound to another candidate fails
  with `IP_IN_USE`.
- Signing in again on the same computer works and invalidates the previous session (`SESSION_REPLACED`
  for the old tab).

Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `429 TOO_MANY_ATTEMPTS`,
`403 NETWORK_NOT_ALLOWED | IP_MISMATCH | IP_IN_USE`, `409 GROUP_NOT_FOUND | POOL_INVALID`.

### 5.2 `GET /api/exam/session/me`

Response `200`: same shape as the login response. Use it on app load to decide between sign-in, lobby,
exam and finished screens. Errors: `401 NOT_SIGNED_IN | SESSION_EXPIRED | SESSION_REPLACED`,
`403 IP_MISMATCH`.

### 5.3 `POST /api/exam/session/logout`

Response `200 {"message":"Signed out"}`. This clears the cookie and invalidates the session. It does
**not** release the IP binding; only the host can do that.

### 5.4 `GET /api/exam/attempt`

Full exam-screen state. Questions are included only when `attempt.status` is `in_progress`. When it is
`finished`, only question summaries are included (no statements or drafts). When it is `not_started`,
`questions` is `[]` and you should use `attempt.questionCount` instead.

```json
{
  "serverTime": "2026-11-28T09:05:00.000Z",
  "heartbeatIntervalMs": 10000,
  "exam": {
    "id": "6b0b...",
    "title": "DSA Mid-sem",
    "instructions": "No phones. Use C++ or Java.",
    "status": "running",
    "durationMinutes": 90,
    "allowedLanguages": ["c++", "java", "javascript"],
    "showResults": false,
    "startedAt": "2026-11-28T09:00:00.000Z",
    "paused": false
  },
  "candidate": { "rollNumber": "21CS001", "name": "Asha Rao", "group": "A" },
  "attempt": {
    "status": "in_progress",
    "startedAt": "2026-11-28T09:01:12.000Z",
    "finishedAt": null,
    "finishReason": null,
    "extraMinutes": 0,
    "deadline": "2026-11-28T10:30:00.000Z",
    "remainingMs": 5100000,
    "questionCount": 2
  },
  "questions": [
    {
      "problemId": "6a1f...",
      "order": 1,
      "title": "Two Sum",
      "difficulty": "easy",
      "points": 10,
      "submissions": 2,
      "lastSubmittedAt": "2026-11-28T09:20:00.000Z",
      "best": null,
      "tags": ["array"],
      "description": "Markdown problem statement…",
      "visibleTestCases": [{ "input": "4\n2 7 11 15\n9", "output": "0 1", "explanation": "…" }],
      "startCode": [
        { "language": "c++", "code": "#include <bits/stdc++.h>\n…" },
        { "language": "java", "code": "…" },
        { "language": "javascript", "code": "…" }
      ]
    }
  ],
  "drafts": [{ "problemId": "6a1f...", "language": "c++", "code": "…", "updatedAt": "2026-11-28T09:19:55.000Z" }],
  "results": null
}
```

Field notes:
- `questions` is sorted by `order`, which is the candidate's own shuffled order. Show "Question 1, 2, …".
- `best` is `{ "score", "passed", "total" }` only when `exam.showResults` is true. Otherwise it is `null`.
- `results` is `{ "totalScore", "maxScore" }` only when `showResults` is true and the candidate has begun.
- `startCode` only lists allowed languages. If a language is missing, start from an empty editor.
- `drafts` has one entry per problem and language. When opening a question, prefer the newest draft, then the
  `localStorage` copy (if newer than the server's `updatedAt`), then `startCode`.
- `deadline` and `remainingMs` are `null` until the host starts the exam. `remainingMs` is frozen while
  paused and `0` once the exam has ended.
- Hidden test cases and reference solutions are never included.

### 5.5 `POST /api/exam/attempt/begin`

No body. Moves `not_started` to `in_progress` and returns the same body as `GET /attempt`. It is idempotent
while `in_progress`. Require fullscreen in the UI before calling it.
Errors: `409 EXAM_NOT_STARTED | EXAM_ENDED | TIME_UP | ATTEMPT_FINISHED`, `423 EXAM_PAUSED`.

### 5.6 `PUT /api/exam/attempt/draft`

```json
{ "problemId": "6a1f...", "language": "c++", "code": "…" }
```

An empty `code` string is allowed. Response `200 {"savedAt":"2026-11-28T09:19:55.000Z"}`.
Errors: `400 VALIDATION_ERROR | LANGUAGE_NOT_ALLOWED`, `404 QUESTION_NOT_FOUND`, `413 CODE_TOO_LONG`,
`409`/`423` for any of the timer blocks (`EXAM_PAUSED`, `TIME_UP`, `ATTEMPT_FINISHED`, `EXAM_ENDED`,
`EXAM_NOT_STARTED`, `ATTEMPT_NOT_STARTED`).

### 5.7 `POST /api/exam/attempt/run`

Runs the code against the **visible** tests only. The body is the same as for draft, but `code` must not be
empty. The request waits in the judge queue, so allow up to about 2 minutes and show a "Running…" state.

Response `200`:

```json
{
  "passed": 1,
  "total": 2,
  "status": "wrong",
  "runtime": 0.021,
  "memory": 3400,
  "errorMessage": "",
  "queuedMs": 140,
  "testCases": [
    {
      "stdin": "4\n2 7 11 15\n9",
      "expectedOutput": "0 1",
      "stdout": "0 1\n",
      "stderr": null,
      "compileOutput": null,
      "statusId": 3,
      "status": "Accepted",
      "time": "0.010",
      "memory": 3400
    }
  ]
}
```

`status` is `accepted`, `wrong` or `error`. `errorMessage` holds the compiler output when the code didn't
compile. `statusId` values follow Judge0: 3 Accepted, 4 Wrong Answer, 5 Time Limit Exceeded,
6 Compilation Error, 7–12 Runtime Error, 13 Internal Error.
Errors: the draft errors, plus `422 NO_SAMPLE_TESTS`, `429 JUDGE_BUSY`, `503 JUDGE_QUEUE_FULL`,
`502 RUNNER_UNAVAILABLE`.

### 5.8 `POST /api/exam/attempt/submit`

Judges the code against the **hidden** tests. The body is the same as for run, and it also saves the code as
the draft. It waits in the queue like run.

Response `201` when `showResults` is false (the default):

```json
{
  "submissionId": "6b0c...",
  "createdAt": "2026-11-28T09:20:00.000Z",
  "submissionsUsed": 3,
  "submissionsAllowed": 25,
  "judged": true
}
```

When `showResults` is true, the response also includes
`"status": "accepted", "passed": 3, "total": 3, "score": 10, "errorMessage": ""`.

Scoring: `score = points × passed / total`, rounded to 2 decimals. The best submission per question counts,
and an earlier submission wins a tie. A runner failure (`502`) is not counted, but it does use one of the
allowed submissions.
Errors: the run errors, plus `429 SUBMISSION_LIMIT`.

### 5.9 `POST /api/exam/attempt/heartbeat`

```json
{ "currentProblemId": "6a1f...", "focused": true, "fullscreen": true }
```

All fields are optional. `currentProblemId` must be one of the candidate's questions or `null`. This works
in every attempt status, including `finished`.

Response `200`:

```json
{
  "serverTime": "2026-11-28T09:21:00.000Z",
  "examStatus": "running",
  "paused": false,
  "attemptStatus": "in_progress",
  "deadline": "2026-11-28T10:30:00.000Z",
  "remainingMs": 4140000,
  "showResults": false,
  "heartbeatIntervalMs": 10000,
  "judgeQueue": { "active": 2, "waiting": 5, "concurrency": 4 }
}
```

How the client should react:
- `paused: true`: show the pause overlay and stop autosaving (keep the `localStorage` copy).
- `attemptStatus: "finished"` or `examStatus: "ended"`: go to the finished screen.
- `attemptStatus` changing from `finished` back to `in_progress`: the host gave extra time, so call
  `GET /attempt` and resume.
- `deadline` changed: an extension, so update the timer.
- `judgeQueue.waiting`: show "N ahead of you" while a run or submit is pending.

### 5.10 `POST /api/exam/attempt/events`

```json
{
  "events": [
    { "type": "fullscreen_exit", "at": "2026-11-28T09:22:01.120Z" },
    { "type": "paste_blocked", "at": "2026-11-28T09:22:05.000Z", "detail": "ctrl+v in editor" }
  ]
}
```

`at` is optional and defaults to the server time. `detail` is optional (up to 300 characters). Unknown
types are ignored.

Response `200 {"accepted":2,"ignored":0}`. After the candidate finishes, the response is
`{"accepted":0,"ignored":n}`. Errors: `400 VALIDATION_ERROR` (not an array, or more than 50 events).

### 5.11 `POST /api/exam/attempt/finish`

No body. This finishes the attempt (`finishReason: "student"`). Any question whose latest draft differs
from its latest submission is auto-submitted. Response `200`: the same body as `GET /attempt` (finished
shape). It is idempotent. Error: `409 ATTEMPT_NOT_STARTED`.

---

## 6. Host endpoints

All of these need the admin `token` cookie (see 1.1).

### Exam object

Returned by create, get, update and every lifecycle action:

```json
{
  "id": "6b0b...",
  "title": "DSA Mid-sem",
  "instructions": "No phones.",
  "durationMinutes": 90,
  "allowedLanguages": ["c++", "java", "javascript"],
  "showResults": false,
  "pointsByDifficulty": { "easy": 10, "medium": 20, "hard": 30 },
  "problemPoints": [{ "problemId": "6a1f...", "points": 50 }],
  "groups": [
    { "name": "A", "mode": "fixed", "problemIds": ["6a1f...", "6a20..."], "counts": null },
    { "name": "B", "mode": "random", "problemIds": ["…"], "counts": { "easy": 1, "medium": 1, "hard": 0 } }
  ],
  "problems": {
    "6a1f...": {
      "id": "6a1f...",
      "title": "Two Sum",
      "difficulty": "easy",
      "tags": ["array"],
      "visibleCount": 2,
      "hiddenCount": 8,
      "languages": ["c++", "java", "javascript"]
    }
  },
  "accessCode": "K7M2QP",
  "status": "draft",
  "clock": {
    "id": "6b0b...",
    "status": "draft",
    "durationMinutes": 90,
    "startedAt": null,
    "endsAt": null,
    "pausedAt": null,
    "extraMinutes": 0,
    "endedAt": null,
    "endReason": null,
    "remainingMs": null,
    "serverTime": "…"
  },
  "openedAt": null,
  "createdAt": "…",
  "updatedAt": "…",
  "warnings": ["Group \"B\": needs 2 hard problem(s) but the pool has 1"],
  "stats": { "candidates": 120, "attempts": 0 }
}
```

Field notes:
- `problems` maps the id of every problem referenced by any group to its summary, so you can render pickers
  without extra calls.
- `warnings` lists pool problems (empty pool, too few problems of a difficulty, missing problem, a problem
  with no hidden tests). Saving a draft is allowed with warnings, but `open` refuses.
- `clock.endsAt` is the global deadline. It already includes pauses and global extensions.
- `clock.remainingMs` is the global time left (not counting per-candidate extensions).
- Points for a question come from `problemPoints` if the problem is listed there, otherwise from
  `pointsByDifficulty`. They are copied onto each candidate's questions at first sign-in.

### 6.1 Problem bank

`GET /api/exam/problems?search=&difficulty=easy|medium|hard&tag=&page=1&limit=50`

Response `200`:

```json
{ "page": 1, "limit": 50, "total": 369, "problems": [ /* problem summaries as in exam.problems */ ] }
```

`limit` is at most 100. `tag` must be one of: array, string, linkedList, stack, tree, graph, dp, greedy,
heap, math, sorting, binarySearch, twoPointers, slidingWindow, backtracking, bitManipulation. Problems with
`hiddenCount: 0` cannot be scored, so disable them in the picker.

### 6.2 Exams

| Method and path | Body | Response | Notes |
|---|---|---|---|
| `GET /api/exam/exams` | | `200 { exams: [ { id, title, status, durationMinutes, accessCode, groups: ["A","B"], clock, candidates, attempts, createdAt } ] }` | Newest first. |
| `POST /api/exam/exams` | Exam input (below). `title` and `durationMinutes` are required. | `201` exam object | Starts as `draft` with a random 6-character access code. |
| `GET /api/exam/exams/:id` | | `200` exam object | |
| `PATCH /api/exam/exams/:id` | Any exam input fields | `200` exam object | `draft` only (otherwise `409 INVALID_STATUS`). Sending `groups` replaces all groups. |
| `DELETE /api/exam/exams/:id` | | `200 {message}` | `draft` only, and only with no attempts. Also removes its candidates. |
| `PATCH /api/exam/exams/:id/settings` | `{ "showResults": true }` | `200` exam object | Any status. Students see the change on their next heartbeat or state fetch. |
| `POST /api/exam/exams/:id/access-code` | | `200 { accessCode }` | New code for future sign-ins. Existing sessions keep working. Not allowed when `ended`. |

Exam input. All fields are optional on PATCH.

```json
{
  "title": "DSA Mid-sem",
  "instructions": "No phones.",
  "durationMinutes": 90,
  "allowedLanguages": ["c++", "java"],
  "showResults": false,
  "pointsByDifficulty": { "easy": 10, "medium": 20, "hard": 30 },
  "problemPoints": [{ "problemId": "6a1f...", "points": 50 }],
  "groups": [
    { "name": "A", "mode": "fixed", "problemIds": ["6a1f...", "6a20..."] },
    { "name": "B", "mode": "random", "problemIds": ["…"], "counts": { "easy": 2, "medium": 1, "hard": 1 } }
  ]
}
```

Limits:
- `title`: 1–120 characters. `instructions`: up to 5,000 characters.
- `durationMinutes`: whole number from 1 to 1440.
- `allowedLanguages`: at least one language.
- Points: 0–1000.
- Groups: up to 50. Names are 1–40 characters and unique (case-insensitive).
- Up to 500 problem ids per group. `counts` values are whole numbers from 0 to 50.

Errors: `400 VALIDATION_ERROR` with `errors: string[]`.

### 6.3 Lifecycle

All are `POST` with no body unless noted, and all return `200` with the exam object unless noted.

| Path | From status | Effect |
|---|---|---|
| `/api/exam/exams/:id/open` | `draft` | Validates and opens the lobby. `422 EXAM_NOT_READY` with `errors` if there are no groups, any pool warning, no candidates, or candidates in unknown groups. |
| `/api/exam/exams/:id/unpublish` | `open` | Back to `draft`. `409 HAS_ATTEMPTS` if anyone has signed in. |
| `/api/exam/exams/:id/start` | `open` | Starts the clock: `endsAt = now + durationMinutes`. |
| `/api/exam/exams/:id/pause` | `running` | Freezes time. |
| `/api/exam/exams/:id/resume` | `paused` | Moves `endsAt` forward by the pause length. |
| `/api/exam/exams/:id/end` | `open`, `running`, `paused` | Ends now. Every unfinished attempt finishes with `host_ended` (drafts auto-submitted). |
| `/api/exam/exams/:id/extend` | `running`, `paused` | Body `{ "minutes": 10 }` extends everyone and returns the exam object. Body `{ "minutes": 5, "candidateId": "…" }` extends one candidate and returns `200 { candidateId, extraMinutes, deadline }`. Minutes: 1–600. |

Extending also reopens attempts that had finished with `time_up` if they now have time left. Those
attempts get a `reopened` event. A per-candidate extension before that candidate's first sign-in returns
`409 NOT_LOGGED_IN`. Wrong status for any action returns `409 INVALID_STATUS`.

### 6.4 Candidates

#### `POST /api/exam/exams/:id/candidates`

Adds one candidate. Uses the same rules as a CSV row below.

```json
{ "rollNumber": "21CS001", "name": "Asha Rao", "group": "A" }
```

Response `201 { id, rollNumber, name, group }`. Errors: `400 VALIDATION_ERROR` with `errors: string[]`,
`409 DUPLICATE_ROLL` if the roll number is already in this exam, `409 INVALID_STATUS` once the exam has
ended.

#### `POST /api/exam/exams/:id/candidates/import`

```json
{ "csv": "rollNumber,name,group\n21CS001,Asha Rao,A\n21CS002,\"Doe, Jane\",B\n", "mode": "merge", "dryRun": true }
```

CSV rules:
- The first row is the header. Column names are case-insensitive, and these aliases are accepted:
  - roll: `rollNumber`, `roll`, `rollno`, `roll_no`, `roll number`, `roll no`, `id`
  - name: `name`, `student`, `studentname`, `student name`, `full name`, `fullname`
  - group: `group`, `batch`, `section`, `lab`, `platform`
- Quoted fields, CRLF line endings and a BOM are supported. At most 5,000 rows.
- Roll numbers are stored in upper case and must match `^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$`.
- The group must match an exam group name (case-insensitive).
- `mode: "merge"` (the default) adds new candidates and updates the name and group of existing ones. A
  candidate who has signed in cannot change group.
- `mode: "replace"` deletes all candidates first. It is only allowed before anyone signs in.
- Allowed in `draft`, `open`, `running` and `paused`.

Response `200`. A dry run doesn't save; otherwise everything is applied:

```json
{
  "dryRun": true,
  "mode": "merge",
  "summary": { "total": 5, "create": 3, "update": 0, "unchanged": 0, "errors": 2, "removed": 0 },
  "rows": [{ "line": 2, "rollNumber": "21CS001", "name": "Asha Rao", "group": "A", "action": "create" }],
  "errors": [{ "line": 5, "rollNumber": "BAD ROLL!", "message": "roll number must be 1-40 letters, digits or . _ / -" }]
}
```

`action` is `create`, `update` or `unchanged`. A real import with any row error returns
`422 IMPORT_INVALID` with the same `summary` and `errors`, and nothing is saved. Always dry-run first and
show the preview.

#### `GET /api/exam/exams/:id/candidates?search=`

`search` matches roll number, name or group. Response `200`:

```json
{
  "candidates": [
    {
      "id": "…",
      "rollNumber": "21CS001",
      "name": "Asha Rao",
      "group": "A",
      "attemptId": "…",
      "status": "in_progress",
      "boundIp": "192.168.1.57",
      "boundAt": "…",
      "firstLoginAt": "…",
      "lastLoginAt": "…"
    }
  ]
}
```

`status` uses the attempt status values, including `not_logged_in`.

#### `DELETE /api/exam/exams/:id/candidates/:candidateId`

Response `200 {message}`. Returns `409 HAS_ATTEMPTS` if the candidate has signed in.

#### `POST /api/exam/exams/:id/candidates/:candidateId/reset-binding`

Use this when a student moves to another computer. It frees the seat binding and signs the candidate out
everywhere. Their work is kept, and they sign in again from the new computer.
Response `200 { "candidateId": "…", "boundIp": null, "previousIp": "192.168.1.57" }`.

### 6.5 Monitoring

#### `GET /api/exam/exams/:id/monitor`

```json
{
  "serverTime": "…",
  "exam": { /* clock object */ },
  "summary": {
    "total": 120,
    "notLoggedIn": 3,
    "notStarted": 2,
    "inProgress": 110,
    "finished": 5,
    "connected": 108,
    "flagged": 4,
    "judgingPending": 0
  },
  "judgeQueue": { "active": 3, "waiting": 12, "concurrency": 4 },
  "rows": [ /* monitor rows, sorted by roll number */ ]
}
```

A **monitor row** is also sent over the WebSocket:

```json
{
  "candidateId": "…",
  "attemptId": "…",
  "rollNumber": "21CS001",
  "name": "Asha Rao",
  "group": "A",
  "status": "in_progress",
  "connected": true,
  "lastHeartbeatAt": "…",
  "ip": "192.168.1.57",
  "currentProblemId": "6a1f...",
  "currentQuestion": 1,
  "focused": true,
  "fullscreen": true,
  "questionCount": 2,
  "score": 13.33,
  "maxScore": 30,
  "solved": 1,
  "submissions": 4,
  "judgingPending": 0,
  "eventTotal": 3,
  "eventCounts": { "fullscreen_exit": 1, "paste_blocked": 1, "tab_hidden": 1 },
  "flagged": true,
  "extraMinutes": 0,
  "deadline": "…",
  "remainingMs": 4100000,
  "startedAt": "…",
  "finishedAt": null,
  "finishReason": null
}
```

Field notes:
- For `not_logged_in` rows, `attemptId`, `ip`, `deadline` and similar fields are `null`, and counts are 0.
- `currentQuestion` is the candidate's own question number (their order).
- `solved` counts questions with every hidden test passed.

#### `GET /api/exam/exams/:id/events?limit=100&before=<iso>&candidateId=<id>`

Newest first. `limit` is at most 500. Use `before` (the oldest `receivedAt` you have) to page back.
Response: `200 { "events": [ event ] }`.

An **event** object:

```json
{
  "id": "…",
  "attemptId": "…",
  "candidateId": "…",
  "rollNumber": "21CS001",
  "name": "Asha Rao",
  "type": "fullscreen_exit",
  "source": "client",
  "at": "…",
  "receivedAt": "…",
  "detail": "",
  "ip": "192.168.1.57"
}
```

#### `GET /api/exam/exams/:id/attempts/:attemptId`

The drill-down for one candidate. Response `200`:

```json
{
  "row": { /* monitor row */ },
  "questions": [
    {
      "problemId": "…",
      "order": 1,
      "title": "Two Sum",
      "difficulty": "easy",
      "points": 10,
      "best": { "score": 10, "passed": 8, "total": 8, "submissionId": "…" }
    }
  ],
  "drafts": [{ "problemId": "…", "language": "c++", "code": "…", "updatedAt": "…" }],
  "submissions": [
    {
      "id": "…",
      "problemId": "…",
      "language": "c++",
      "code": "…",
      "kind": "manual",
      "status": "accepted",
      "passed": 8,
      "total": 8,
      "score": 10,
      "errorMessage": "",
      "runnerError": "",
      "results": [{ "statusId": 3, "status": "Accepted", "time": 0.01, "memory": 3400 }],
      "createdAt": "…",
      "judgedAt": "…"
    }
  ],
  "events": [ /* event objects, oldest first */ ]
}
```

`best` is `null` if the question has no judged submission. `submissions` are oldest first. `results`
contains per-hidden-test verdicts only; hidden inputs and outputs are not stored.

### 6.6 Results

#### `GET /api/exam/exams/:id/results.csv`

Returns `text/csv` (UTF-8 with BOM, CRLF line endings) as an attachment download. There is one row per
candidate, including those who never signed in. Columns:

`rollNumber, name, group, ip, status, finishReason, startedAt, finishedAt, extraMinutes`, then one column
per question title written as `<title> [<points>]` (blank if the question wasn't assigned to that
candidate), then `totalScore, maxScore, submissions, eventTotal`, then one count column per event type (all
client and server types, in the order listed in section 2).

Cells that start with `=`, `+`, `-` or `@` are prefixed with `'` to block spreadsheet formula injection.

#### `GET /api/exam/exams/:id/results.json`

Returned as an attachment download:

```json
{
  "exam": { "id": "…", "title": "…", "status": "ended", "clock": { }, "groups": ["A", "B"] },
  "generatedAt": "…",
  "judgingPending": 0,
  "questions": [{ "problemId": "…", "title": "Two Sum", "difficulty": "easy", "points": 10 }],
  "candidates": [
    {
      "candidateId": "…",
      "attemptId": "…",
      "rollNumber": "21CS001",
      "name": "Asha Rao",
      "group": "A",
      "ip": "…",
      "status": "finished",
      "startedAt": "…",
      "finishedAt": "…",
      "finishReason": "time_up",
      "extraMinutes": 0,
      "totalScore": 13.33,
      "maxScore": 30,
      "submissionCount": 4,
      "judgingPending": 0,
      "eventTotal": 3,
      "eventCounts": { },
      "questions": [
        {
          "problemId": "…",
          "order": 1,
          "title": "Two Sum",
          "points": 10,
          "score": 10,
          "passed": 8,
          "total": 8,
          "submissionId": "…",
          "finalSource": "submission",
          "language": "c++",
          "finalCode": "…"
        }
      ]
    }
  ]
}
```

`finalCode` is the code of the best submission. If there is no submission, it falls back to the latest draft
(`finalSource: "draft"`), or `null`. If `judgingPending > 0`, auto-submissions are still being judged, so
show a warning and refresh.

### 6.7 Plagiarism

#### `POST /api/exam/exams/:id/plagiarism`

Body `{ "threshold": 0.8 }` (optional; default `EXAM_PLAGIARISM_THRESHOLD`, range 0–1). This compares every
pair of candidates' final code per question and stores the report.

How it works:
- Code is tokenised with comments and whitespace removed, and identifiers and literals normalised. Renamed
  variables still match.
- The fingerprints use winnowed k-grams and are compared by Jaccard similarity.
- Code shared with the problem's start code is ignored.
- Very short solutions (fewer than 5 fingerprints) are skipped.

Response `201`:

```json
{
  "id": "…",
  "createdAt": "…",
  "threshold": 0.8,
  "questions": [{ "problemId": "…", "title": "Two Sum", "compared": 98, "skipped": 4 }],
  "pairs": [
    {
      "problemId": "…",
      "title": "Two Sum",
      "similarity": 0.94,
      "a": { "attemptId": "…", "candidateId": "…", "rollNumber": "21CS001", "name": "…", "group": "A" },
      "b": { "attemptId": "…", "candidateId": "…", "rollNumber": "21CS014", "name": "…", "group": "A" }
    }
  ]
}
```

`pairs` is sorted by similarity, highest first, and only includes pairs at or above the threshold.

#### `GET /api/exam/exams/:id/plagiarism`

Returns the latest report in the same shape. Returns `404 REPORT_NOT_FOUND` if none exists yet.

#### `GET /api/exam/exams/:id/plagiarism/compare?problemId=&a=<attemptId>&b=<attemptId>`

For the side-by-side view. Response `200`:

```json
{
  "problem": { "id": "…", "title": "Two Sum" },
  "similarity": 0.94,
  "a": {
    "attemptId": "…",
    "candidateId": "…",
    "rollNumber": "21CS001",
    "name": "…",
    "group": "A",
    "language": "c++",
    "source": "submission",
    "code": "…"
  },
  "b": { /* same shape */ }
}
```

---

## 7. Live monitor WebSocket

`ws://<host>/api/exam/live?examId=<id>`. Use `wss://` if the page is served over HTTPS.

**Authentication:** the admin `token` cookie is sent automatically by the browser (same origin). The
request must come from the same origin, or from an origin listed in `FRONTEND_URLS`, and from
`EXAM_HOST_CIDRS` if that is set.

**Rejections:** the handshake is refused with an HTTP status: 400 bad id, 401 not signed in, 403
non-admin or wrong origin or network, 404 unknown exam. Browsers only report a failed connection, so
fall back to polling.

**Direction:** server to client only. Clients never need to send anything; the server pings every 30 s.

Messages are JSON objects with a `type` field:

| `type` | Payload | When | What to do |
|---|---|---|---|
| `hello` | `{ examId, serverTime }` | Right after connecting | Fetch `GET /monitor` for the full snapshot. |
| `exam` | `{ exam: clock }` | Open, start, pause, resume, extend, end, settings change, auto-end | Replace the exam clock. |
| `attempt` | `{ row: monitorRow }` | Sign-in, begin, finish, heartbeat changes (focus, fullscreen, current question, reconnect), disconnect detected, score change, extension, binding reset | Upsert by `row.candidateId`. |
| `event` | `{ event }` | Each proctor event | Prepend to the live feed and raise an alert for serious types. |
| `submission` | `{ submission: { id, attemptId, candidateId, rollNumber, problemId, title, language, kind, status, passed, total, score, createdAt, judgedAt } }` | When a submission is created (`pending`) and again when judged | Update the activity feed. |
| `refresh` | `{ reason: "candidates" \| "extended" }` | Candidates imported or removed, or a global extension | Refetch `GET /monitor`. |

Reconnect with exponential backoff (1 s, 2 s, 5 s, 10 s, capped). Refetch the snapshot after every
reconnect, because messages sent while disconnected are not replayed.

---

## 8. Typical flows

**Host**

1. `POST /api/user/login` (admin).
2. `GET /api/exam/problems` and `POST /api/exam/exams` with groups (draft).
3. Import candidates: `POST /candidates/import` with `{dryRun: true}`, review the preview, then send it
   again without `dryRun`.
4. `POST /open`. Project `lanUrls[0]` and the access code (and a QR code of the URL).
5. When the students are seated: `POST /start`.
6. Monitor over the WebSocket. Use `pause`, `resume`, `extend` and `reset-binding` as needed.
7. `POST /end` (or let the time run out). Wait until `summary.judgingPending == 0`.
8. Download `results.csv` and `results.json`, run `POST /plagiarism`, then back up the database.

**Student**

1. `GET /api/exam/config`. If `clientAllowed` is false, show "connect to the exam network".
2. `POST /session/login`, then show the lobby (`GET /attempt`, heartbeats; show "waiting for the
   invigilator" until `examStatus` is `running`).
3. Enter fullscreen, then `POST /attempt/begin`.
4. Work: drafts every few seconds, `run` for sample tests, `submit` for hidden tests, heartbeats, and
   batched events.
5. `POST /attempt/finish`, or let the time run out. Then show the finished screen (with scores only if
   `showResults` is on).
