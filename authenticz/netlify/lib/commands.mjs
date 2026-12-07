const user = (d, r = true) => ({ type: 6, name: "user", description: d, required: r });
const amount = { type: 4, name: "amount", description: "Amount in £", required: true, min_value: 1 };
export const CMDS = [
  { name: "usernamelink", description: "Link your Xbox gamertag to your wallet" },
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
