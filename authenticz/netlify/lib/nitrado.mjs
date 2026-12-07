import { process } from "../../cloudflare/src/lib/compat.js";
const api = async (p, H) => { const r = await fetch("https://api.nitrado.net" + p, { headers: H }); if (!r.ok) throw new Error(`Nitrado ${r.status}`); return r.json() };
export async function getAdm() {
  const H = { Authorization: "Bearer " + (process.env.NITRADO_TOKEN || "") };
  const sid = process.env.SERVICE_ID || String((await api("/services", H)).data.services.find(x => x.type === "gameserver")?.id || "");
  if (!sid) throw new Error("No game server found");
  const info = (await api(`/services/${sid}/gameservers`, H)).data.gameserver;
  const dir = (process.env.ADM_DIR || `/games/${info.username}/noftp/dayzxb/config/`).replace(/\/?$/, "/");
  const list = (await api(`/services/${sid}/gameservers/file_server/list?dir=${encodeURIComponent(dir)}`, H)).data.entries;
  const adm = list.filter(f => /\.ADM$/i.test(f.name)).sort((a, b) => b.modified_at - a.modified_at)[0];
  if (!adm) throw new Error("No .ADM log found");
  const dl = (await api(`/services/${sid}/gameservers/file_server/download?file=${encodeURIComponent(adm.path)}`, H)).data.token;
  const recent = list.filter(f => /\.ADM$/i.test(f.name)).sort((a, b) => b.modified_at - a.modified_at).slice(0, 8).map(f => ({ name: f.name, created: f.created_at ? new Date(f.created_at * 1000).toISOString() : null, modified: f.modified_at ? new Date(f.modified_at * 1000).toISOString() : null }));
  return { name: adm.name, recent, text: await (await fetch(dl.url, { headers: H })).text() };
}
