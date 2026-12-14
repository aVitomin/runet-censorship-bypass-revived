# PAC download bounds browser QA

Use a completed unpacked Chromium build in current Chrome and Brave. Keep service-worker
DevTools open. Use only a controlled loopback HTTP server; do not change the
Windows system proxy and do not put credentials, private URLs, or repository
files in any response.

1. Configure a custom loopback PAC URL whose headers arrive immediately and
   whose valid body never finishes. Confirm the operation reports the sanitized
   timeout after 30 seconds, the request is closed, and no PAC artifact or proxy
   application is recorded.
2. Repeat with one valid chunk followed by a pause longer than 30 seconds.
   Confirm the same result and that a later normal refresh succeeds.
3. Stream valid chunked PAC data just over 16 MiB without `Content-Length`.
   Confirm the byte cap keeps the last valid cached PAC. Use controlled response
   doubles for a falsely small declared size. A browser can stop reading at the
   declared length before the extension sees any surplus bytes.
4. Serve a declared length over 16 MiB. Confirm rejection occurs before the
   body is transferred. Then serve bodies exactly at and one byte above the
   limit and confirm only the exact-limit body is accepted.
5. Split a multi-byte UTF-8 character across response chunks in an otherwise
   valid PAC. Confirm it downloads, persists, cooks, and applies normally. Then
   serve malformed continuation bytes and an incomplete sequence at EOF;
   confirm both return a sanitized UTF-8 error and preserve existing artifacts.
6. Return `304 Not Modified` for a request with matching provider definition,
   URL, validators and verified raw bytes. Repeat after deleting or corrupting
   the raw artifact. Confirm one unconditional retry at the same endpoint.
   Return valid bytes, then repeat with another 304. Only verified bytes can
   reach the cooker. Failure retains the prior mode, including OFF.
7. Put a stalled, malformed-UTF-8, or oversized URL before a valid URL in one
   provider. Confirm
   ordered fallback reaches the valid URL and the error/popup surfaces expose
   no PAC text, URL query or fragment, or response details.
8. During a stalled download, force the worker to stop and then restart it.
   Confirm no partial artifact appears, the previous applied PAC remains
   represented correctly and a fresh valid download succeeds. For a separate
   idle-suspension check, detach DevTools first.

For each rejection, inspect the service-worker console, extension storage,
IndexedDB artifacts, proxy settings/activity, and popup/options status. Record
browser versions and whether stream cancellation visibly closes the loopback
connection. Automated tests establish byte and callback behavior; this checklist
is the remaining real-browser lifecycle confirmation.
