import { getStore, process } from "../../cloudflare/src/lib/compat.js";
import crypto from "node:crypto";
import { update, push } from "../lib/wallet.mjs";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const sign = (value, KEY) => crypto.createHmac("sha256", KEY).update(value).digest("base64url");
function sessionId(req, KEY) {
  const raw = (req.headers.get("cookie") || "").match(/(?:^|; )s=([^;]+)/)?.[1];
  if (!raw || !KEY) return null;
  const [payload, signature] = raw.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload, KEY);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try { const value = JSON.parse(Buffer.from(payload, "base64url")); return value.exp > Date.now() ? value.id : null; } catch { return null; }
}
const ukDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const defaults = {
  enabled: { loot: true, horde: true, gas: true },
  lootTiers: [
    { id: "standard", name: "Standard Supply Airdrop", description: "Food, water, basic medical supplies, clothing and everyday survival equipment.", package: "Food and drink · basic medical supplies · civilian clothing · backpacks · utility equipment · common ammunition", price: null, enabled: true },
    { id: "military", name: "Military Airdrop", description: "A stronger military package for geared survivors.", package: "Military clothing · combat helmet · plate carrier · military backpack · assault rifle package with compatible magazines and ammunition · medical supplies · grenades", price: null, enabled: true },
    { id: "elite", name: "Elite Black Market Airdrop", description: "Premium weapons, armour, explosives and medical supplies.", package: "1 M4A1 · 1 FAL/LAR · 1 VSD/SVD where supported · compatible suppressors and attachments · 4 M4, 3 FAL/LAR and 2 SVD magazines · extra ammunition · 2 plate carriers with pouches and holsters · 2 combat helmets · 2 NVG sets · 2 tactical clothing kits · high-capacity backpacks · IED, plastic explosive and remote detonator · 2 medical kits, blood bags, saline, morphine and epinephrine · 2 frag and 2 smoke grenades · rangefinder and military knife", price: 20000, enabled: true }
  ],
  horde: { prices: { "10": 20000, "20": 35000, "30": 50000, "45": 70000, "60": 90000 }, maxZombies: 200, durations: [10, 20, 30, 45, 60] },
  gas: { prices: { "10": 20000, "20": 35000, "30": 50000, "45": 70000, "60": 90000 }, durations: [10, 20, 30, 45, 60] },
  airdropDuration: 30,
  notes: "Prices must be configured by an administrator before the corresponding purchase can be made."
};
async function getConfig(store) {
  const saved = await store.get("config", { type: "json" }) || {};
  const mergePrices = (base, custom) => Object.fromEntries(Object.entries(base).map(([k, fallback]) => {
    const value = Number(custom?.[k]); return [k, Number.isSafeInteger(value) && value >= 1 ? value : fallback];
  }));
  return {
    ...defaults, ...saved,
    enabled: { ...defaults.enabled, ...(saved.enabled || {}) },
    lootTiers: defaults.lootTiers.map(t => ({ ...t, ...(saved.lootTiers || []).find(x => x.id === t.id) })),
    horde: { ...defaults.horde, ...(saved.horde || {}), prices: mergePrices(defaults.horde.prices, saved.horde?.prices) },
    gas: { ...defaults.gas, ...(saved.gas || {}), prices: mergePrices(defaults.gas.prices, saved.gas?.prices) }
  };
}
async function listPrefix(store, prefix) {
  const { blobs = [] } = await store.list({ prefix });
  const out = [];
  for (const item of blobs) { const v = await store.get(item.key, { type: "json" }); if (v) out.push(v); }
  return out;
}
function priceFor(config, body) {
  if (body.type === "loot") {
    if (!config.enabled.loot) throw new Error("Loot airdrops are currently disabled.");
    const tier = config.lootTiers.find(x => x.id === body.tier && x.enabled);
    if (!tier || !Number.isSafeInteger(Number(tier.price)) || Number(tier.price) < 1) throw new Error("That airdrop tier is not available yet. Ask an admin to configure its price.");
    return { price: Number(tier.price), event: tier.name, details: { tier: tier.id, duration: config.airdropDuration || 30 } };
  }
  if (body.type === "horde") {
    const zombies = Number(body.zombies), duration = Number(body.duration), h = config.horde;
    if (!config.enabled.horde || !h.durations.includes(duration) || !Number.isInteger(zombies) || zombies < 10 || zombies > Math.min(200, h.maxZombies) || zombies % 10) throw new Error("Choose 10–200 zombies in steps of 10 and a valid duration.");
    const maxPrice = Number(h.prices?.[String(duration)]);
    if (!Number.isSafeInteger(maxPrice) || maxPrice < 1) throw new Error("That zombie horde duration has not been priced by an admin yet.");
    const price = Math.max(1, Math.ceil(maxPrice * zombies / 200));
    return { price, event: "Zombie Horde", details: { zombies, duration, maxZombiesPrice: maxPrice } };
  }
  if (body.type === "gas") {
    const duration = Number(body.duration), g = config.gas;
    const price = g.prices[String(duration)];
    if (!config.enabled.gas || !g.durations.includes(duration) || !Number.isSafeInteger(Number(price)) || Number(price) < 1) throw new Error("That gas airdrop duration is not available yet. Ask an admin to configure its price.");
    return { price: Number(price), event: "Custom Gas Airdrop", details: { duration } };
  }
  throw new Error("Unknown event type.");
}
async function mutate(store, key, fn) {
  for (let i = 0; i < 8; i++) {
    const current = await store.getWithMetadata(key, { type: "json" });
    if (!current?.data) throw new Error("Record not found.");
    const next = fn(structuredClone(current.data));
    const result = await store.setJSON(key, next, { onlyIfMatch: current.etag });
    if (result?.modified !== false) return next;
  }
  throw new Error("This record is being changed by another request. Please retry.");
}
export default async req => {
  const KEY = process.env.SESSION_SECRET || "";
  const ADMINS = new Set((process.env.ADMIN_IDS || "").split(",").map(x => x.trim()).filter(Boolean));
  const url = new URL(req.url), path = url.pathname, id = sessionId(req, KEY), admin = !!id && ADMINS.has(id);
  const wallet = getStore("wallet"), orders = getStore("world-event-orders"), configStore = getStore("world-event-settings");
  if (path === "/api/world-events" && req.method === "GET") {
    const config = await getConfig(configStore);
    const mine = id ? (await listPrefix(orders, "o/")).filter(x => x.discordId === id).sort((a,b) => b.created - a.created).slice(0,30) : [];
    const all = admin ? (await listPrefix(orders, "o/")).sort((a,b) => b.created - a.created).slice(0,200) : undefined;
    const user = id ? await wallet.get("u/" + id, { type: "json" }) : null;
    return json({ config, orders: mine, adminOrders: all, balance: user?.balance ?? null, gamertags: user?.gts || [], admin });
  }
  if (path === "/api/world-events/purchase" && req.method === "POST") {
    if (!id) return json({ error: "Log in with Discord before ordering an event." }, 401);
    const user = await wallet.get("u/" + id, { type: "json" });
    if (!user?.gts?.length) return json({ error: "Link an Xbox gamertag to your Discord account before ordering." }, 400);
    const body = await req.json().catch(() => ({}));
    const gamertag = user.gts.find(g => String(g).toLowerCase() === String(body.gamertag || user.gts[0]).trim().toLowerCase());
    if (!gamertag) return json({ error: "Choose a gamertag already linked to your Discord account." }, 400);
    let priced;
    try { priced = priceFor(await getConfig(configStore), body); } catch (e) { return json({ error: e.message }, 400); }
    const orderId = "AZ-" + crypto.randomBytes(5).toString("hex").toUpperCase(), day = ukDay();
    const order = { id: orderId, discordId: id, discordName: user.name || id, gamertag, type: body.type, event: priced.event, details: priced.details, price: priced.price, created: Date.now(), day, paymentStatus: "Paid", status: "Pending", adminNotes: "", refundIssued: false, history: [{ status: "Pending", at: Date.now(), by: "system", note: "Purchase submitted" }] };
    await orders.setJSON("o/" + orderId, order);
    try {
      await update(wallet, "u/" + id, u => {
        if (!u.gts?.length) throw new Error("Link an Xbox gamertag before ordering.");
        if (!u.gts?.some(g => String(g).toLowerCase() === gamertag.toLowerCase())) throw new Error("That gamertag is no longer linked to your account.");
        u.eventDailyByGamertag ||= {};
        const gt = gamertag.toLowerCase();
        u.eventDailyByGamertag[gt] ||= {};
        for (const oldDay of Object.keys(u.eventDailyByGamertag[gt])) if (oldDay < day) delete u.eventDailyByGamertag[gt][oldDay];
        const daily = u.eventDailyByGamertag[gt][day] || {};
        if (daily[body.type]) throw new Error("You have already purchased this event type today for this gamertag. You can buy one of each event category per UK day, per gamertag.");
        if ((u.balance || 0) < priced.price) throw new Error(`Not enough wallet funds. Your balance is £${Number(u.balance || 0).toLocaleString("en-GB")}.`);
        u.balance -= priced.price;
        u.eventDailyByGamertag[gt][day] ||= {}; u.eventDailyByGamertag[gt][day][body.type] = orderId;
        push(u, -priced.price, `World event ${orderId}: ${priced.event}`);
        return u;
      });
    } catch (e) { await orders.delete("o/" + orderId); return json({ error: e.message }, 400); }
    return json({ ok: true, order: { id: orderId, event: order.event, price: order.price, status: order.status }, message: "Order received. It is awaiting admin review; the event has not been deployed yet." }, 201);
  }
  if (path === "/api/admin/world-events/config" && req.method === "PUT") {
    if (!admin) return json({ error: "Admins only." }, 403);
    const body = await req.json().catch(() => ({}));
    const current = await getConfig(configStore);
    const safePrice = (value, fallback) => { if (value === "" || value === null) return fallback; const n = Number(value); return Number.isSafeInteger(n) && n >= 0 ? n : fallback; };
    const next = {
      ...current,
      enabled: { loot: body.enabled?.loot !== false, horde: body.enabled?.horde !== false, gas: body.enabled?.gas !== false },
      lootTiers: current.lootTiers.map(t => ({ ...t, enabled: body.lootTiers?.[t.id]?.enabled !== false, price: safePrice(body.lootTiers?.[t.id]?.price, t.price) })),
      horde: {
        ...current.horde,
        prices: { ...current.horde.prices, ...Object.fromEntries([10,20,30,45,60].map(n => [String(n), safePrice(body.horde?.prices?.[String(n)], current.horde.prices[String(n)])])) },
        maxZombies: Math.min(200, Math.max(10, Number.isInteger(Number(body.horde?.maxZombies)) ? Number(body.horde.maxZombies) : current.horde.maxZombies))
      },
      gas: { ...current.gas, prices: { ...current.gas.prices, ...Object.fromEntries([10,20,30,45,60].map(n => [String(n), safePrice(body.gas?.prices?.[String(n)], current.gas.prices[String(n)])])) } }
    };
    await configStore.setJSON("config", next);
    return json({ ok: true, config: next });
  }
  const orderMatch = path.match(/^\/api\/admin\/world-events\/orders\/([^/]+)$/);
  if (orderMatch && req.method === "PATCH") {
    if (!admin) return json({ error: "Admins only." }, 403);
    const orderId = decodeURIComponent(orderMatch[1]), body = await req.json().catch(() => ({}));
    const allowed = ["Pending", "Approved", "Queued", "Deploying", "Deployed", "Rejected", "Refunded", "Failed"];
    if (!allowed.includes(body.status)) return json({ error: "Invalid order status." }, 400);
    let order;
    try {
      order = await mutate(orders, "o/" + orderId, o => {
        if (o.refundIssued) throw new Error("This order has already been refunded and is locked.");
        if (o.refundPending && !["Rejected", "Refunded", "Failed"].includes(body.status)) throw new Error("This order has a pending refund and must be reconciled first.");
        o.status = body.status; o.adminNotes = String(body.notes || o.adminNotes || "").slice(0, 1000);
        o.history ||= []; o.history.push({ status: body.status, at: Date.now(), by: id, note: String(body.notes || "").slice(0, 300) });
        if (["Rejected", "Refunded", "Failed"].includes(body.status)) o.refundPending = true;
        return o;
      });
    } catch (e) { return json({ error: e.message }, 409); }
    if (["Rejected", "Refunded", "Failed"].includes(body.status)) {
      try {
        await update(wallet, "u/" + order.discordId, u => {
          u.eventRefunds ||= [];
          if (!u.eventRefunds.includes(order.id)) {
            u.balance = (u.balance || 0) + order.price;
            push(u, order.price, `Refund ${order.id}: ${body.status}`);
            u.eventRefunds.push(order.id);
            u.eventRefunds = u.eventRefunds.slice(-500);
          }
        });
        order = await mutate(orders, "o/" + orderId, o => { o.refundIssued = true; o.refundPending = false; o.paymentStatus = "Refunded"; return o; });
      } catch (e) { return json({ error: `Refund is pending and can safely be retried: ${e.message}` }, 500); }
    }
    return json({ ok: true, order });
  }
  return json({ error: "Not found." }, 404);
};
export const config = { path: ["/api/world-events", "/api/world-events/purchase", "/api/admin/world-events/config", "/api/admin/world-events/orders/*"] };
