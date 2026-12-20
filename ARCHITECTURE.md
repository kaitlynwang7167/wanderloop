# Wanderloop — Architecture

## Design principle
Push compute to the client and the edge; keep the server stateless and minimal.
Video rendering (Canvas + MediaRecorder) runs entirely on the visitor's device,
so marginal cost per user is ~$0 and there is no rendering bottleneck to scale.

## System
- **Static app** (vanilla JS, ~320KB app.js): GitHub Pages today, Cloudflare Pages-ready
  (`_headers` sets HSTS/CSP-adjacent headers + immutable caching for css/js/assets,
  must-revalidate for index.html).
- **Metrics worker** (Cloudflare Workers + KV): anonymous funnel counters only.
  Events allowlisted server-side; no cookies/IPs/photos/routes stored.
- **Accounts worker** (Cloudflare Workers + D1): magic-link auth, saved trips,
  public gallery. Rate-limited write endpoints, strict input validation.
- **CI** (GitHub Actions): syntax checks, feature-marker tests, Lighthouse budget,
  deploy on merge to main.

## Scaling bottlenecks, in order
1. KV write throughput (~1 write/sec/key) on hot counter keys → sample/batch
   events, or move counters to Durable Objects.
2. D1 write limits on gallery submissions → edge-cache gallery reads, queue writes.
3. Abuse on write endpoints → rate limits + Turnstile on submission.
4. Client render time on low-end phones → resolution tiers (540/720/1080/4K),
   export queue, fit-to-length.

## Privacy
Photos never leave the device. Share links encode the route in the URL hash
(never sent to a server). Metrics are anonymous counts; client_error is sanitized.
