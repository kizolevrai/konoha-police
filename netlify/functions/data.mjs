import { getStore } from "@netlify/blobs";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const respond = (value, status = 200, revision) => new Response(JSON.stringify(value), {
  status, headers: revision ? { ...headers, "X-Konoha-Revision": revision } : headers,
});

export function handler(store) {
  return async (req) => {
    if (req.method === "GET") {
      const blob = await store.getWithMetadata("state", { type: "json" });
      return respond(blob?.data ?? null, 200, blob?.etag ?? "empty");
    }

    if (req.method !== "POST") return respond({ error: "method_not_allowed" }, 405);
    // Do not accept an unversioned write from a previously opened copy of the app.
    const expected = req.headers.get("X-Konoha-Revision");
    if (!expected) return respond({ error: "reload_required" }, 428);

    let state;
    try { state = await req.json(); } catch { return respond({ error: "invalid_json" }, 400); }
    if (!state || !Array.isArray(state.ag) || !Array.isArray(state.us) || !Array.isArray(state.logs) || !Array.isArray(state.dr)) {
      return respond({ error: "invalid_state" }, 400);
    }
    const result = await store.setJSON("state", state, expected === "empty" ? { onlyIfNew: true } : { onlyIfMatch: expected });
    if (!result.modified) return respond({ error: "revision_conflict" }, 409);
    return respond({ ok: true }, 200, result.etag);
  };
}

export default (req) => handler(getStore({ name: "konoha", consistency: "strong" }))(req);
