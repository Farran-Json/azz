// Discord slash commands: /usernamelink /balance /pay /top /take /give. Set the app's "Interactions Endpoint URL" to https://YOURSITE/api/discord
import { getStore, process } from "../../cloudflare/src/lib/compat.js";
import crypto from "node:crypto";
import { money, label, everyone, adjust, transfer } from "../lib/wallet.mjs";
import { CMDS } from "../lib/commands.mjs";
import { reviewClaim } from "../lib/bounties.mjs";
const reply = o => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
const say = (content, priv) => reply({ type: 4, data: { content, flags: priv ? 64 : 0 } });
export default async req => {
  const admins = new Set((process.env.ADMIN_IDS || "").split(",").map(s => s.trim()).filter(Boolean));
  const KEY = (process.env.DISCORD_PUBLIC_KEY || "").trim();
  if (req.method === "GET") return new Response("Discord endpoint is live (v15, commands in code: " + CMDS.map(c => c.name).join(", ") + "). Public key: " + (KEY.length === 64 ? "OK" : KEY ? `wrong length (${KEY.length}, should be 64)` : "MISSING"));
  const raw = await req.text(); let ok = false;
  try {
    const pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(KEY, "hex")]), format: "der", type: "spki" });
    ok = crypto.verify(null, Buffer.from(req.headers.get("x-signature-timestamp") + raw), pub, Buffer.from(req.headers.get("x-signature-ed25519") || "", "hex"));
  } catch {}
  if (!ok) return new Response("bad signature", { status: 401 });
  const i = JSON.parse(raw);
  if (i.type === 1) return reply({ type: 1 });
  if (i.type !== 2) return say("Unsupported", true);
  const st = getStore("wallet"), bountyStore = getStore("bounties"), me = (i.member?.user || i.user).id, d = i.data, site = new URL(req.url).origin, admin = admins.has(me);
  const o = Object.fromEntries((d.options || []).map(x => [x.name, x.value]));
  const nope = `You haven't linked your gamertag yet. Log in with Discord at ${site} (Wallet tab) and link it first.`;
  try {
    if (d.name === "bounty-add") {
      if (!admin) return say("Staff only.", true);
      const target = String(o.gamertag || "").trim(), reward = Math.trunc(Number(o.reward) || 0), reason = String(o.reason || "").trim().slice(0, 160);
      if (!target || reward < 1 || !reason) return say("Please enter a target, positive reward and reason.", true);
      const id = crypto.randomBytes(3).toString("hex").toUpperCase(), item = { id, target, reward, reason, created: Date.now(), createdBy: me, status: "active" };
      await bountyStore.setJSON("b/" + id, item); return say(`✅ Bounty **${id}** created for **${target}** — **£${reward.toLocaleString("en-GB")}**\nReason: ${reason}\nWebsite: ${site}`);
    }
    if (d.name === "bounty-list") {
      const list = (await bountyStore.list({ prefix: "b/" })).blobs, rows = [];
      for (const b of list) { const x = await bountyStore.get(b.key, { type: "json" }); if (x?.status === "active") rows.push(x); }
      rows.sort((a,b)=>b.created-a.created);
      return say(rows.length ? "**Active Bounties**\n" + rows.map(x=>`**${x.id}** — ${x.target} — £${x.reward.toLocaleString("en-GB")}\n${x.reason}`).join("\n\n") + `\n\nWebsite: ${site}` : `No active bounties. Website: ${site}`);
    }
    if (d.name === "bounty-remove") {
      if (!admin) return say("Staff only.", true);
      const id = String(o.bounty || "").toUpperCase(), x = await bountyStore.get("b/" + id, {type:"json"});
      if (!x || x.status !== "active") return say("Active bounty not found.", true);
      x.status = "cancelled"; x.closedAt = Date.now(); await bountyStore.setJSON("b/" + id, x); return say(`Bounty **${id}** cancelled.`);
    }
    if (d.name === "bounty-claims") {
      if (!admin) return say("Staff only.", true);
      const list = (await bountyStore.list({prefix:"c/"})).blobs, rows=[];
      for (const b of list) { const x=await bountyStore.get(b.key,{type:"json"}); if(x?.status==="pending") rows.push(x); }
      return say(rows.length ? "**Pending Claims**\n" + rows.map(x=>`**${x.id}** — ${x.gamertag} for bounty ${x.bountyId}\n${x.evidence}`).join("\n\n") + "\nUse `/bounty-review` with claim ID and decision." : "No pending claims.", true);
    }
    if (d.name === "bounty-review") {
      if (!admin) return say("Staff only.", true);
      const id=String(o.claim||"").toUpperCase(), claim=await bountyStore.get("c/"+id,{type:"json"});
      if(!claim||claim.status!=="pending") return say("Pending claim not found.",true);
      try {
        const r = await reviewClaim(bountyStore, st, me, id, o.decision === "approve" ? "approve" : "reject");
        return say(r.decision === "approve" ? `✅ Approved claim **${id}** for bounty ${claim.bountyId}. **${r.money}** was paid into ${claim.gamertag}'s wallet.` : `❌ Rejected claim **${id}**.`);
      } catch (e) { return say(e.message, true) }
    }
    if (d.name === "usernamelink") {
      const u = await st.get("u/" + me, { type: "json" });
      if (u?.gts?.length) return say(`You're linked as **${u.gts.join(", ")}**. Balance: **${money(u.balance)}**`, true);
      return say(`To link your gamertag, log in with Discord at ${site} (Wallet tab), then type your gamertag in and tap **Link gamertag**.`, true);
    }
    if (d.name === "balance") {
      const t = o.user || me;
      if (t !== me && !admin) return say("Only admins can check other players.", true);
      const u = await st.get("u/" + t, { type: "json" });
      if (!u) return say(t === me ? nope : "That player hasn't linked yet.", true);
      return say(`${t === me ? "Your" : label(u) + "'s"} balance: **${money(u.balance)}**`, true);
    }
    if (d.name === "pay") {
      if (!(await st.get("u/" + me, { type: "json" }))) return say(nope, true);
      if (!(await st.get("u/" + o.user, { type: "json" }))) return say("That player hasn't linked yet on the website.", true);
      await transfer(st, me, o.user, o.amount);
      return say(`<@${me}> paid <@${o.user}> **${money(o.amount)}**`);
    }
    if (d.name === "top") {
      const t = (await everyone(st)).filter(x => x.gts?.length && x.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 10);
      return say(t.length ? "**Richest players**\n" + t.map((x, n) => `${n + 1}. ${label(x)} - ${money(x.balance)}`).join("\n") : "Nobody has any money yet.");
    }
    if (d.name === "take" || d.name === "give") {
      if (!admin) return say("Admins only.", true);
      const take = d.name === "take", a = Math.abs(Math.trunc(o.amount)), why = o.item ? o.item.slice(0, 50) : "";
      const u = await adjust(st, o.user, take ? -a : a, why && (take ? "Purchase: " : "Credit: ") + why);
      return say(`${take ? "Charged" : "Gave"} <@${o.user}> **${money(a)}**${why ? ` (${why})` : ""}. New balance: ${money(u.balance)}`);
    }
  } catch (e) { return say(e.message, true) }
  return say("Unknown command", true);
};
export const config = { path: "/api/discord" };
