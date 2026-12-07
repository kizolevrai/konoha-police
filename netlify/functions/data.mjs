import { getStore } from "@netlify/blobs";

export default async (req) => {
  const store = getStore("konoha");
  if (req.method === "POST") {
    await store.set("state", await req.text());
    return new Response("ok");
  }
  const data = await store.get("state");
  return new Response(data || "null", {
    headers: { "Content-Type": "application/json" },
  });
};
