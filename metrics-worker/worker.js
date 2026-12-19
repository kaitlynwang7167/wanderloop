// Travel Wrapped Maker — free anonymous metrics counter
// Cloudflare Workers (free tier: 100k requests/day) + KV (free tier).
// Counts events only. Stores no IPs, no cookies, no user data.

const ALLOWED_EVENTS = new Set([
  "page_view", "route_started", "stop_added", "photo_added", "video_exported",
  "share_clicked", "template_used", "globe_used", "challenge_created",
  "qr_created", "embed_copied", "gallery_submitted",
]);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    // POST /event  { "event": "video_exported", "props": { "resolution": "1080" } }
    if (request.method === "POST" && url.pathname === "/event") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "bad json" }, 400); }
      const event = String(body.event || "");
      if (!ALLOWED_EVENTS.has(event)) return json({ error: "unknown event" }, 400);

      const day = new Date().toISOString().slice(0, 10);
      await bump(env, `total:${event}`);
      await bump(env, `day:${day}:${event}`);
      const res = body.props && body.props.resolution;
      if (event === "video_exported" && res) await bump(env, `total:export:${String(res).slice(0, 8)}`);
      return json({ ok: true });
    }

    // GET /stats  -> totals + last 30 days (protect with ?key=YOUR_SECRET if you set STATS_KEY)
    if (request.method === "GET" && url.pathname === "/stats") {
      if (env.STATS_KEY && url.searchParams.get("key") !== env.STATS_KEY)
        return json({ error: "unauthorized" }, 401);
      const out = { totals: {}, days: {} };
      for (const e of ALLOWED_EVENTS) out.totals[e] = await read(env, `total:${e}`);
      for (const r of ["540", "720", "1080", "2160"])
        out.totals[`export_${r}`] = await read(env, `total:export:${r}`);
      for (let i = 0; i < 30; i++) {
        const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
        out.days[d] = {};
        for (const e of ALLOWED_EVENTS) out.days[d][e] = await read(env, `day:${d}:${e}`);
      }
      return json(out);
    }

    return json({ error: "not found" }, 404);
  },
};

async function bump(env, key) {
  const cur = parseInt((await env.METRICS.get(key)) || "0", 10);
  await env.METRICS.put(key, String(cur + 1));
}
async function read(env, key) {
  return parseInt((await env.METRICS.get(key)) || "0", 10);
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status, headers: { "Content-Type": "application/json", ...cors },
  });
}
