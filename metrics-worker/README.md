# Metrics counter (free)

Anonymous event counts for Travel Wrapped Maker, on Cloudflare's free tier
(Workers: 100k requests/day free; KV: free tier included). No cookies,
no IPs stored, no personal data — just counters like `video_exported`.

## Deploy (5 minutes, $0)
1. Create a free Cloudflare account: https://dash.cloudflare.com/sign-up
2. Install wrangler: `npm i -g wrangler` then `wrangler login`
3. Create the KV namespace: `wrangler kv namespace create METRICS`
   Paste the returned `id` into `wrangler.toml`.
4. (Optional) Protect your stats: `wrangler secret put STATS_KEY`
5. Deploy: `wrangler deploy`
   You get a URL like `https://travel-wrapped-metrics.<you>.workers.dev`
6. In the site's `js/app.js`, set:
   `const METRICS_ENDPOINT = "https://travel-wrapped-metrics.<you>.workers.dev";`
   Redeploy the site (GitHub Pages). Done.

## See your numbers
`https://travel-wrapped-metrics.<you>.workers.dev/stats?key=YOUR_SECRET`
Returns totals + last 30 days: page views, routes started, stops/photos
added, videos exported (and by resolution).
