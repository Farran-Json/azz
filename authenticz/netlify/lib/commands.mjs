import { traderGroups } from "./trader.mjs";
const user = (d, r = true) => ({ type: 6, name: "user", description: d, required: r });
const amount = { type: 4, name: "amount", description: "Amount in £", required: true, min_value: 1 };
export const CMDS = [
  { name: "usernamelink", description: "Link your Xbox gamertag to your wallet (no website needed)", options: [{ type: 3, name: "gamertag", description: "Your Xbox gamertag. Leave blank to see what you're linked as", required: false, max_length: 20 }] },
  { name: "usernameunlink", description: "Remove a gamertag you linked by typing it in", options: [{ type: 3, name: "gamertag", description: "The gamertag to remove", required: true, max_length: 20 }] },
  { name: "traderprices", description: "Trader price list: what you can BUY and what it costs", options: [{ type: 3, name: "category", description: "Pick a category (leave blank to see them all)", required: false, choices: traderGroups("buy").map(g => ({ name: g.label.slice(0, 100), value: g.label.slice(0, 100) })) }, { type: 3, name: "search", description: "Search for an item by name", required: false, max_length: 40 }] },
  { name: "tradesell", description: "Trader sell prices: what the trader PAYS you for your items", options: [{ type: 3, name: "category", description: "Pick a category (leave blank to see them all)", required: false, choices: traderGroups("sell").map(g => ({ name: g.label.slice(0, 100), value: g.label.slice(0, 100) })) }, { type: 3, name: "search", description: "Search for an item by name", required: false, max_length: 40 }] },
  { name: "balance", description: "Check your balance", options: [user("Admins only: check another player", false)] },
  { name: "pay", description: "Send £ to another player", options: [user("Who to pay"), amount] },
  { name: "top", description: "Richest players" },
  { name: "take", description: "Admin: charge a player for a trader purchase", options: [user("Player"), amount, { type: 3, name: "item", description: "What they bought", required: false }] },
  { name: "give", description: "Admin: give a player money", options: [user("Player"), amount, { type: 3, name: "item", description: "Reason", required: false }] },
  { name: "bounty-add", description: "Admin: create a website bounty", options: [{type:3,name:"gamertag",description:"Target gamertag",required:true},{type:4,name:"reward",description:"Reward in £",required:true,min_value:1},{type:3,name:"reason",description:"Reason for bounty",required:true}] },
  { name: "bounty-list", description: "List active website bounties" },
  { name: "bounty-claims", description: "Admin: view submitted bounty claims" },
  { name: "bounty-review", description: "Admin: approve or reject a bounty claim", options: [{type:3,name:"claim",description:"Claim ID",required:true},{type:3,name:"decision",description:"approve or reject",required:true,choices:[{name:"Approve",value:"approve"},{name:"Reject",value:"reject"}]}] },
  { name: "bounty-remove", description: "Admin: remove an active bounty", options: [{type:3,name:"bounty",description:"Bounty ID",required:true}] }
];
