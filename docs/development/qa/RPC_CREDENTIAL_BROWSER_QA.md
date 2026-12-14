# Chromium RPC credential browser QA

Use an unpacked Chromium build and a dedicated test proxy account. Never record the
test password in screenshots, logs, issue text, or this checklist.

## Automated coverage

Run the [Chromium browser smoke](../TESTING.md#chromium-browser-smoke) before
the manual checks. Retry entries in `chrome.storage.session` may hold the
request ID, normalized challenger host and port, count, update time and an
optional `generationId`. They must not hold usernames, passwords, authorization
headers, URLs or realms. Verify worker recreation separately from extension
reload and browser restart.

## Settings and persistence

- Configure one authenticated own proxy, close the settings page, then reopen
  both the popup and full settings.
- Confirm the settings page shows the configured username and a redacted
  password placeholder, never the stored password. Confirm the popup shows only
  candidate availability/counts.
- Save unrelated settings. Reopen Settings and confirm the saved proxy still
  has its credential placeholder. Apply before testing a new connection.
- Change only the proxy username while leaving the redacted password placeholder
  untouched. Confirm the stored password is preserved.
- With the placeholder untouched, change the proxy type, host, or port and
  confirm the save is rejected. Enter a replacement password and confirm the
  endpoint change then succeeds.
- Replace the password and save. Reopen Settings and check the placeholder.
  Before Apply, the previous credentials remain active. Apply, then verify the
  replacement on a fresh request with no reused browser authentication.
- Clear both credential fields and save. After Apply, verify that the extension
  does not supply credentials for a new challenge.
- Add and remove proxy rows, including two rows that share an endpoint, and
  confirm a redacted password is never transferred to the wrong row.
- Reorder distinct authenticated rows and confirm each password follows its
  original row. Attempt to reorder credential-bearing duplicate rows and
  confirm the save is rejected without changing either credential.
- Leave settings open, replace the password from a second settings page, then
  save an unrelated PAC-modifier change from the older page. Confirm the stale
  save is rejected and the newer saved password survives. Apply it separately
  before checking network authentication.
- Leave a current settings page open, restart the service worker, and save an
  unrelated PAC-modifier change. Confirm the current reference remains valid.
- Enter a replacement or empty password and confirm the page sends explicit
  password intent without preservation metadata. Confirm a request containing
  both forms is rejected.

## Authentication

- Use an authorized test proxy and trigger an authentication challenge.
  Confirm the extension authenticates with the applied credentials without
  exposing them in diagnostic output, screenshots or exported reports.
- Restart or suspend the service worker, retry authentication, and confirm the
  durable credential still works without first opening an extension page. A
  full Chrome restart before a previously unused proxy and forced
  mid-challenge worker termination are automated. Natural idle suspension timing
  remains a browser-managed boundary rather than a timing-based test.

## DevTools inspection

- Inspect service-worker and popup/settings DevTools while opening pages and
  performing each save above.
- Inspect runtime message responses for `getState`, `getPacMods`, `setPacMods`,
  `normalizePacMods`, and `validatePacMods`. Confirm no response contains a
  password field, credential-bearing proxy URL/string, or reusable secret.
- Confirm the full-settings proxy model contains only the editable username,
  `hasCredentials`, `hasPassword`, a durable-state revision, and non-secret
  preservation metadata bound to revision, source index, type, host, port, and
  username.
- Confirm PAC status and diagnostic responses do not expose a PAC-modifier hash
  derived from authentication data.
- Trigger validation and operation errors and confirm messages/details contain
  neither credentials nor unsanitized credential-bearing URLs.
- Inspect proxy-auth status, health, migration, notifications, console output,
  and extension activity records for credential leakage.
