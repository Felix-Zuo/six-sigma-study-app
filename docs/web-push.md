# Private Web Push

The browser subscription is separate from material synchronization. It receives an
encrypted, generic arrival notification containing only `materialId` and
`revision`; titles, article bodies, notes and pairing credentials are never in a
push payload. Opening a notification visits the same-origin `push.html` handoff,
which offers `flyview://material?id=…` without requiring browser pairing.

The dedicated worker at `/push-worker.js` uses the scope `/push.html`. A new subscription can be registered before any textbook or offline reader assets have downloaded. An active existing subscription is reused.

## Enrollment

- `POST /api/push {action:"ticket",source:"android"|"browser"}` requires the
  existing Bearer pairing credential. It returns a five-minute setup URL whose
  fragment contains a random one-use ticket. The setup page immediately removes
  that fragment from browser history and waits for an explicit permission click.
- `GET /api/push?action=key` exposes only the public VAPID key. VAPID private keys
  are initialized by an authenticated enrollment and stored in private Blob.
- `POST {action:"subscribe",ticket,subscription}` accepts only the official
  same-origin setup page. Repeating the exact subscription with the same ticket
  is safe; a different subscription cannot reuse it. The response has `id` and a
  scoped `revokeToken`. Those credentials can only revoke or test that browser.
- `POST {action:"test",id,revokeToken}` sends a generic test to that subscription
  alone, limited to one attempt per 30 seconds. An accepted provider request does
  not prove the device displayed a notification.
- `POST {action:"unsubscribe",id,revokeToken}` removes the private registration.
  The setup page also unsubscribes its local PushManager subscription.

Android-origin enrollment returns a ten-minute completion proof in a
`flyview://push-ready?ticket=…` link. The app must verify it with an authenticated
`POST {action:"complete",ticket,nativeDaily:{article,report,notificationsAllowed}}`
before changing its local notification preference. Success returns
`{browserRegistered:true,subscriptionId}`. It disables only the native ordinary
material notification channel, leaving background storage/synchronization intact.

The native worker refreshes
`POST {action:"native-policy",subscriptionId,nativeDaily:{article,report,notificationsAllowed}}`.
Only an Android-origin registration can delegate daily alerts to native alarms.
A fresh, permitted and enabled native daily slot suppresses that browser's
duplicate daily push. The snapshot expires after 30 minutes; missing permissions,
disabled slots or stale snapshots fall back to Web Push. Device/OS delays mean
perfect cross-channel deduplication is not guaranteed during stale periods.

## Sending and retries

`notifyMaterialCommitted(material,{env,storeFactory,now,fetchImpl})` is exported
from `server/web-push.mjs`; normal callers need only the material. It returns
`{sent,skipped,failed,expired}`. Both a successful material POST and the server's
due-time delivery worker can call it. Future content, tombstones and empty bodies
do not send notifications. Notification failures never change the material save
result. Server-side scheduled delivery is needed to wake up for prepublished
content; a service worker alone does not schedule server work.

Private Blob records use `(materialId,revision,subscriptionId)` delivery keys and
conditional leases. Daily reports retain one key per `(materialId,subscriptionId)`
using the original revision-1 marker, so late statistics updates do not alert
again. Repeated successful deliveries are skipped; transient errors
have backoff and at most three attempts when the delivery function is called
again. Calls during an active lease or backoff count as `failed` (pending), so a
queue consumer does not acknowledge them prematurely. The sender itself does not
create a retry timer. Provider `404`/`410`
removes expired registrations. An uncertain network acknowledgement may require
retry; a stable provider Topic and notification tag collapse duplicates.

Outgoing requests allow only exact HTTPS hosts `fcm.googleapis.com`,
`updates.push.services.mozilla.com` and `web.push.apple.com`, never redirects or
alternate ports. Subscription encryption keys must be valid P-256 points.

## Validation and limits

- `node scripts/qa-web-push.mjs`: ticket/auth/origin/revocation, SSRF boundaries,
  actual AES128GCM payload decryption and VAPID verification, competing send
  claims, retries, expiration, native permission/freshness fallback, worker
  notification and deep-link behavior.
- `node scripts/qa-web-push-browser.mjs`: actual page in isolated mobile Chromium
  with a simulated PushManager and local API fixture. It checks consent, ticket
  removal, registration/test/withdrawal and native handoff. No production
  credentials or push services are used.

Actual device delivery still depends on the browser push service, connectivity,
system permission and power management. Automated provider acceptance or simulated
browser tests are not evidence of an Android system notification appearing.
