# Changes for the hosted foundation

- Extracted the general rate limiter, upload MIME allowlist and admin authorization from the server, carrying forward the newer source's modular layout. The hosted AI limiter and fail-closed route checks remain in place. Admin authorization requires a constant-time comparison of the Bearer secret and retains the hosted length and placeholder checks.
- Applied the newer source's optional polling username; status does not create a link if no username was returned.
- Kept the hosted foundation's already newer esbuild requirement and existing npm lock. Its Render, Docker, webhook, Firestore, free-tier and frontend behavior are retained.
- Added private Telegram photo batches with Photos only and Word report options. File delivery, state reset, batch isolation and report evidence handling are covered by credential-free checks. Word reports use the built-in structure and evidence from the current batch.

The newer-source export did not include the hosted dependency lock or binary assets. Those remain present from the hosted foundation. An older note saying connect or audit were unprotected does not apply to this hosted base.
