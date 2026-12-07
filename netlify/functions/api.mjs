// KiyimBor do'koni uchun API: kirish, ro'yxatdan o'tish, mahsulotlar, zakazlar.
// Ma'lumotlar Netlify Blobs'da saqlanadi.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

// Egasi logini. Paroli kodda emas — Netlify'dagi OWNER_PASSWORD o'zgaruvchisida.
const OWNER_LOGIN = (process.env.OWNER_LOGIN || "Samir8096").toLowerCase();
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || "";
const TOKEN_DAYS = 30;

const store = (name) => getStore({ name, consistency: "strong" });

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const fail = (message, status = 400) => json({ error: message }, status);

// ---- Sessiya tokeni (HMAC imzo) ----
let cachedSecret = null;
async function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  const cfg = store("config");
  let s = await cfg.get("secret");
  if (!s) {
    await cfg.set("secret", crypto.randomBytes(32).toString("hex"), { onlyIfNew: true });
    s = await cfg.get("secret");
  }
  cachedSecret = s;
  return s;
}
const b64 = (s) => Buffer.from(s).toString("base64url");
async function makeToken(payload) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_DAYS * 864e5 }));
  const sig = crypto.createHmac("sha256", await getSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}
async function readToken(req) {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const good = crypto.createHmac("sha256", await getSecret()).update(body).digest("base64url");
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

// ---- Parol ----
function hashPassword(pw, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(pw, salt, 32).toString("hex") };
}
function checkPassword(pw, salt, hash) {
  const h = crypto.scryptSync(pw, salt, 32);
  const want = Buffer.from(hash, "hex");
  return h.length === want.length && crypto.timingSafeEqual(h, want);
}
function safeEqual(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// "90 123 45 67" va "+998901234567" -> "998901234567"
const cleanPhone = (p) => {
  const d = String(p || "").replace(/\D/g, "");
  return d.length === 9 ? "998" + d : d;
};
const clip = (s, n) => String(s ?? "").trim().slice(0, n);
const newId = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const toPrice = (v) => Math.max(0, Math.round(Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0));

async function listAll(name) {
  const s = store(name);
  const { blobs } = await s.list();
  const items = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })));
  return items.filter(Boolean);
}

export default async (req) => {
  const url = new URL(req.url);
  const [route, id] = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const method = req.method;
  let body = {};
  if (method === "POST" || method === "PATCH") {
    try { body = await req.json(); } catch { body = {}; }
  }

  try {
    // ---------- Ro'yxatdan o'tish ----------
    if (route === "register" && method === "POST") {
      const name = clip(body.name, 60);
      const phone = cleanPhone(body.phone);
      const password = String(body.password || "");
      if (name.length < 2) return fail("Ismingizni yozing");
      if (phone.length < 9 || phone.length > 15) return fail("Telefon raqam noto'g'ri");
      if (password.length < 4) return fail("Parol kamida 4 ta belgi bo'lsin");
      const user = { name, phone, ...hashPassword(password), createdAt: Date.now() };
      const { modified } = await store("users").setJSON(phone, user, { onlyIfNew: true });
      if (!modified) return fail("Bu raqam bilan allaqachon ro'yxatdan o'tilgan. Kirish bo'limidan kiring");
      const token = await makeToken({ role: "user", phone, name });
      return json({ token, user: { role: "user", name, phone } });
    }

    // ---------- Kirish ----------
    if (route === "login" && method === "POST") {
      const login = clip(body.login, 40);
      const password = String(body.password || "");
      if (login.toLowerCase() === OWNER_LOGIN) {
        if (!OWNER_PASSWORD || !safeEqual(password, OWNER_PASSWORD)) return fail("Login yoki parol xato", 401);
        const token = await makeToken({ role: "owner", name: "Do'kon egasi" });
        return json({ token, user: { role: "owner", name: "Do'kon egasi" } });
      }
      const phone = cleanPhone(login);
      const user = phone ? await store("users").get(phone, { type: "json" }) : null;
      if (!user || !checkPassword(password, user.salt, user.hash)) return fail("Telefon yoki parol xato", 401);
      const token = await makeToken({ role: "user", phone, name: user.name });
      return json({ token, user: { role: "user", name: user.name, phone } });
    }

    // ---------- Rasm (ochiq: <img> teglari uchun) ----------
    if (route === "image" && id && method === "GET") {
      const entry = await store("images").getWithMetadata(id, { type: "arrayBuffer" });
      if (entry === null) return new Response("Topilmadi", { status: 404 });
      return new Response(entry.data, {
        headers: {
          "content-type": entry.metadata?.type || "image/jpeg",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }

    // Qolgan hammasi uchun kirish kerak
    const me = await readToken(req);
    if (!me) return fail("Iltimos, qaytadan kiring", 401);
    const isOwner = me.role === "owner";

    if (route === "me" && method === "GET") return json({ user: { role: me.role, name: me.name, phone: me.phone } });

    // ---------- Mahsulotlar ----------
    if (route === "products") {
      if (method === "GET") {
        const items = await listAll("products");
        items.sort((a, b) => b.createdAt - a.createdAt);
        return json({ products: items });
      }
      if (!isOwner) return fail("Ruxsat yo'q", 403);

      if (method === "POST") {
        const name = clip(body.name, 80);
        const desc = clip(body.desc, 1000);
        const price = toPrice(body.price);
        if (name.length < 2) return fail("Mahsulot nomini yozing");
        if (!price) return fail("Narxini yozing");
        const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(String(body.image || ""));
        if (!m) return fail("Rasm tanlang");
        const buf = Buffer.from(m[2], "base64");
        if (buf.length > 4 * 1024 * 1024) return fail("Rasm juda katta");
        const pid = newId();
        await store("images").set(pid, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), {
          metadata: { type: m[1] },
        });
        const product = { id: pid, name, desc, price, image: `/api/image/${pid}`, createdAt: Date.now() };
        await store("products").setJSON(pid, product);
        return json({ product });
      }
      if (method === "DELETE" && id) {
        await store("products").delete(id);
        await store("images").delete(id);
        return json({ ok: true });
      }
    }

    // ---------- Zakazlar ----------
    if (route === "orders") {
      if (method === "POST") {
        if (isOwner) return fail("Egasi zakaz bera olmaydi");
        const raw = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
        if (!raw.length) return fail("Savat bo'sh");
        const items = [];
        for (const it of raw) {
          const p = await store("products").get(String(it.productId || ""), { type: "json" });
          if (!p) continue;
          const qty = Math.min(Math.max(parseInt(it.qty, 10) || 1, 1), 99);
          items.push({ productId: p.id, name: p.name, image: p.image, price: p.price, qty });
        }
        if (!items.length) return fail("Mahsulotlar topilmadi — sahifani yangilang");
        const user = await store("users").get(me.phone, { type: "json" });
        const order = {
          id: newId(),
          name: user?.name || me.name,
          phone: me.phone,
          items,
          total: items.reduce((s, i) => s + i.price * i.qty, 0),
          note: clip(body.note, 500),
          status: "bajarilmadi",
          createdAt: Date.now(),
        };
        await store("orders").setJSON(order.id, order);
        return json({ order });
      }
      if (method === "GET") {
        let items = await listAll("orders");
        if (!isOwner) items = items.filter((o) => o.phone === me.phone);
        items.sort((a, b) => b.createdAt - a.createdAt);
        return json({ orders: items });
      }
      if (!isOwner) return fail("Ruxsat yo'q", 403);
      if (method === "PATCH" && id) {
        const s = store("orders");
        const order = await s.get(id, { type: "json" });
        if (!order) return fail("Zakaz topilmadi", 404);
        if (["bajarildi", "bajarilmadi"].includes(body.status)) order.status = body.status;
        await s.setJSON(id, order);
        return json({ order });
      }
      if (method === "DELETE" && id) {
        await store("orders").delete(id);
        return json({ ok: true });
      }
    }

    return fail("Topilmadi", 404);
  } catch (err) {
    console.error(err);
    return fail("Serverda xatolik. Keyinroq urinib ko'ring", 500);
  }
};

export const config = { path: "/api/*" };
