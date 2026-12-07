// Discord slash commands: /usernamelink /usernameunlink /traderprices /tradesell /balance /pay /top /take /give + bounty commands. Set the app's "Interactions Endpoint URL" to https://YOURSITE/api/discord
import { getStore, process } from "../../cloudflare/src/lib/compat.js";
import crypto from "node:crypto";
import { money, label, everyone, adjust, transfer, update, gtKey, RATES } from "../lib/wallet.mjs";
import { traderGroups, itemLine, searchItems } from "../lib/trader.mjs";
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
  const nope = "You haven't linked your gamertag yet. Type `/usernamelink` and enter your Xbox gamertag.";
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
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
    if (d.name === "traderprices" || d.name === "tradesell") {
      const mode = d.name === "traderprices" ? "buy" : "sell", groups = traderGroups(mode);
      const title = mode === "buy" ? "🛒 Trader — what you can BUY" : "💷 Trader — what the trader PAYS you";
      const embed = (t, desc) => reply({ type: 4, data: { flags: 64, embeds: [{ title: t, description: desc.slice(0, 3900), color: 0xb35cff, footer: { text: `Full list and wallet: ${site}` } }] } });
      const q = String(o.search || "").trim();
      if (q) {
        const hits = searchItems(mode, q);
        if (!hits.length) return say(`No items matching **${q.replace(/[*_`~|>]/g, "")}**. Try a shorter word, or run the command with no search to see the categories.`, true);
        return embed(`${title} — “${q.replace(/[*_`~|>]/g, "")}”`, hits.slice(0, 25).map(h => `${itemLine(h.item)} · ${h.group}`).join("\n") + (hits.length > 25 ? `\n…and ${hits.length - 25} more. Search for something more specific.` : ""));
      }
      if (o.category) {
        const g = groups.find(x => x.label === o.category);
        if (!g) return say("I couldn't find that category.", true);
        let text = "", shown = 0;
        for (const it of g.items) { const line = itemLine(it) + "\n"; if (text.length + line.length > 3700) break; text += line; shown++; }
        return embed(`${title} — ${g.label}`, text + (shown < g.items.length ? `\n…and ${g.items.length - shown} more. Use the **search** option to find a specific item.` : ""));
      }
      return embed(title, groups.map(g => `• **${g.label}** (${g.items.length} items)`).join("\n") + `\n\nRun \`/${d.name}\` again and pick a **category**, or type an item in **search**.`);
    }
    if (d.name === "usernamelink") {
      const gt = String(o.gamertag || "").trim().replace(/\s+/g, " "), who = i.member?.user || i.user;
      let u = await st.get("u/" + me, { type: "json" });
      if (!gt) {
        if (u?.gts?.length) return say(`You're linked as **${u.gts.join(", ")}**. Balance: **${money(u.balance)}**`, true);
        return say("You're not linked yet. Type `/usernamelink` and put your Xbox gamertag in the **gamertag** box.", true);
      }
      if (!/^[A-Za-z0-9 #_.-]{1,20}$/.test(gt)) return say("That doesn't look like a gamertag (letters, numbers, spaces, # _ . - only, up to 20 characters).", true);
      if (!u) { await st.setJSON("u/" + me, { id: me, name: who.global_name || who.username, gts: [], typed: [], link: "none", balance: 0, ledger: [], joined: Date.now() }, { onlyIfNew: true }); u = await st.get("u/" + me, { type: "json" }); }
      if ((u.gts || []).some(t => same(t, gt))) return say(`**${gt}** is already linked to you.`, true);
      if ((u.gts || []).length >= RATES.maxAccounts) return say(`You can only link ${RATES.maxAccounts} gamertags. Remove one with /usernameunlink first.`, true);
      const w = await st.setJSON(gtKey(gt), me, { onlyIfNew: true });
      if (w && w.modified === false) return say("That gamertag is already linked to another Discord account. Ask an admin if it's really yours.", true);
      try { await update(st, "u/" + me, x => { x.gts = [...(x.gts || []), gt]; x.typed = [...(x.typed || []), gt]; x.link = "ok" }); }
      catch (e) { await st.delete(gtKey(gt)); return say(e.message, true); }
      return say(`✅ Linked **${gt}** to your Discord account. You can now use /balance, /pay and the rest.`, true);
    }
    if (d.name === "usernameunlink") {
      const gt = String(o.gamertag || "").trim();
      try {
        await update(st, "u/" + me, x => { if (!(x.typed || []).some(t => same(t, gt))) throw new Error("I can only remove gamertags you typed in. Xbox ones come from your Discord connections."); x.gts = (x.gts || []).filter(t => !same(t, gt)); x.typed = (x.typed || []).filter(t => !same(t, gt)); });
        if ((await st.get(gtKey(gt), { type: "json" })) === me) await st.delete(gtKey(gt));
        return say(`Removed **${gt}** from your account.`, true);
      } catch (e) { return say(e.message, true); }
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
