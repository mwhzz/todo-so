// ফোনে নোটিফিকেশন পাঠায় (Web Push)। Supabase > Edge Functions এ "notify" নামে বসাতে হয়।
// যা লাগে সব ডাটাবেস থেকে request এর সাথেই আসে, তাই এখানে কোনো secret বসাতে হয় না।

const enc = new TextEncoder();
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type",
};
// শুধু আসল push সার্ভিসে পাঠায়, যাতে কেউ এটা দিয়ে অন্য কোথাও request পাঠাতে না পারে
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

const b64 = (a: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(a as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

// RFC 8291: লেখাটা এমনভাবে এনক্রিপ্ট হয় যে শুধু ওই ফোনই পড়তে পারে, Google/Apple ও না
async function encrypt(text: string, p256dh: string, auth: string) {
  const theirs = unb64(p256dh);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const pub = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, pair.privateKey, 256));
  const one = new Uint8Array([1]);
  const ikm = await hmac(await hmac(unb64(auth), shared), join(enc.encode("WebPush: info\0"), theirs, ours, one));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, join(enc.encode("Content-Encoding: aes128gcm\0"), one))).slice(0, 16);
  const nonce = (await hmac(prk, join(enc.encode("Content-Encoding: nonce\0"), one))).slice(0, 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key,
    join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

type Vapid = { public: string; private: string; subject: string };
async function authorization(endpoint: string, v: Vapid) {
  const pub = unb64(v.public);
  const key = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x: b64(pub.slice(1, 33)), y: b64(pub.slice(33, 65)), d: v.private,
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const head = part({ typ: "JWT", alg: "ES256" }) + "." + part({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: v.subject,
  });
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head));
  return `vapid t=${head}.${b64(sig)}, k=${v.public}`;
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; lang: string };
async function send(s: Sub, vapid: Vapid, data: Record<string, unknown>) {
  try {
    const url = new URL(s.endpoint);
    if (url.protocol !== "https:" || !HOSTS.test(url.hostname)) return { id: s.id, status: 410 };
    const res = await fetch(s.endpoint, {
      method: "POST",
      headers: {
        Authorization: await authorization(s.endpoint, vapid),
        "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
        TTL: "86400", Urgency: "high",
      },
      body: await encrypt(JSON.stringify({ ...data, lang: s.lang }), s.p256dh, s.auth),
    });
    if (!res.ok) console.error("push", url.hostname, res.status, (await res.text()).slice(0, 200));
    return { id: s.id, status: res.status };
  } catch (e) {
    console.error("push", e);
    return { id: s.id, status: 0 };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method === "GET") return Response.json({ ok: true, notify: 1 }, { headers: CORS });
  try {
    const { vapid, subs, data } = await req.json();
    const done = await Promise.all((subs as Sub[]).slice(0, 50).map((s) => send(s, vapid, data)));
    // gone: যে ফোন থেকে অ্যাপ মুছে ফেলা হয়েছে; ডাটাবেস এগুলো বাদ দেয়
    return Response.json({
      sent: done.filter((d) => d.status >= 200 && d.status < 300).length,
      gone: done.filter((d) => d.status === 404 || d.status === 410).map((d) => d.id),
    }, { headers: CORS });
  } catch {
    return Response.json({ error: "bad request" }, { status: 400, headers: CORS });
  }
});
