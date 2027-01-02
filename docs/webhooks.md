# Webhooks

Progressor can post a short message to a web address of yours when something happens in a project, so
Slack, n8n, Zapier, Make or your own script can react: post in a channel, open a ticket, start a build.

Nothing is sent until you add an address, and the **Webhooks** switch under **Settings › Features** turns
it all off. Webhooks are set up on the computer that runs Progressor only, never from a phone or another
device on your network.

## Setting one up

1. Open the dashboard, then **Settings › Notifications › Webhooks**.
2. Paste the address that should get the messages (it starts with `https://`, or `http://` for something
   on your own network such as n8n at home) and press **Add address**.
3. Untick the events you don't want. Every event is on to start with.
4. Press **Send a test**. The page says whether the address answered OK.

Each address gets its own **secret**: press **Show** or **Copy** to give it to the receiver, so it can check
that a message really came from your Progressor. **Make a new secret** replaces it; the receiver then needs
the new one.

## The events

| Event | Sent when |
| --- | --- |
| `goal.finished` | a Goal is finished |
| `task.started` | your AI starts a Task |
| `question.waiting` | your AI asks you something and waits for the answer |
| `check.failed` | the CI checks for a Goal's commits fail (needs **Pull requests and CI checks** on) |
| `manual_test.waiting` | a manual test needs you |
| `test` | you pressed **Send a test** |

Each happening is sent once. The dashboard's background process sends them, a moment after the plan
changes, so it has to be running (it starts with your AI app).

## What is sent

A `POST` with `Content-Type: application/json` and a body like this:

```json
{
  "event": "goal.finished",
  "id": "5f0c2b8e-3a51-4c7e-9a3d-1b2f8e6c7d90",
  "sentAt": "2026-12-11T15:30:12.000Z",
  "text": "A goal is finished: \"Login page\" in Shop.",
  "project": { "id": "shop-1a2b3c", "name": "Shop" },
  "goal": { "id": "login-page", "title": "Login page", "url": "http://localhost:23682/?project=shop-1a2b3c#/goal/login-page" },
  "task": { "id": "t2", "title": "Sign-in form" }
}
```

`task` is there for `task.started` only. `text` is one plain sentence, ready to show in a chat. `goal.url`
opens the goal on your dashboard.

The headers:

| Header | What it holds |
| --- | --- |
| `X-Progressor-Event` | the event, as in the body |
| `X-Progressor-Delivery` | the delivery's ID (the body's `id`): the same on every try, so a repeat can be dropped |
| `X-Progressor-Signature-256` | `sha256=` and the HMAC-SHA256 of the raw body, keyed with the address's secret, in hex |

If the address can't be reached, or answers 408, 429 or a 5xx error, Progressor tries again after 2, 10
and 30 seconds. Any other answer is final. Each request runs in a short-lived process of its own, so
webhooks add nothing to Progressor's memory while idle.

## Checking the signature

Work out the HMAC-SHA256 of the body exactly as it arrived (before parsing it) with your secret, and
compare it to the header in constant time.

Node.js:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function fromProgressor(rawBody, header, secret) {
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}
```

Python:

```python
import hashlib, hmac

def from_progressor(raw_body: bytes, header: str, secret: str) -> bool:
    want = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, header or "")
```

## Example: Slack

**Simplest: a Slack incoming webhook.** In Slack, create an app with *Incoming Webhooks* turned on, add
one to a channel, and paste its `https://hooks.slack.com/services/...` address into Settings › Notifications › Webhooks.
Slack shows the message's `text` line in the channel. Slack doesn't check the signature, so keep the
address private, and pick only the events you want in the channel (for example just `goal.finished` and
`question.waiting`).

**With Slack Workflow Builder.** Make a workflow that starts *From a webhook*, add the variables `text`
and `event` (both text), and use them in a *Send a message* step. Paste the workflow's webhook address
into Settings › Notifications › Webhooks.

## Example: n8n

1. Add a **Webhook** node: method `POST`, a path such as `progressor`. Under *Options*, turn on
   **Raw Body**, so the body can be checked exactly as sent. Copy its production URL into Settings ›
   Webhooks (n8n on your own network can use `http://`).
2. Add a **Code** node that checks the signature and passes the event on. The secret goes in an n8n
   credential or environment variable, not in the workflow itself; `crypto` must be allowed for Code
   nodes (`NODE_FUNCTION_ALLOW_BUILTIN=crypto`):

   ```js
   const crypto = require("crypto");
   const item = $input.first();
   const raw = Buffer.from(item.binary.data.data, "base64");
   const header = item.json.headers["x-progressor-signature-256"] ?? "";
   const want = "sha256=" + crypto.createHmac("sha256", $env.PROGRESSOR_SECRET).update(raw).digest("hex");
   if (header.length !== want.length || !crypto.timingSafeEqual(Buffer.from(header), Buffer.from(want)))
     throw new Error("Not from Progressor");
   return [{ json: JSON.parse(raw.toString("utf8")) }];
   ```

3. Add a **Switch** node on `{{ $json.event }}` and send each event where you like: a Slack or Discord
   message for `goal.finished`, an issue in your tracker for `check.failed`, an email for
   `question.waiting`.
4. Activate the workflow, then press **Send a test** in Settings › Notifications › Webhooks.

## Zapier and Make

Use *Webhooks by Zapier › Catch Hook* (or Make's *Custom webhook*) and paste its address. They can't
check the signature, so treat their address as the secret and keep it private.
