"use strict";
// Explicit research gate; a historical pass never authorizes live trading.
const target=Object.freeze({return30dPct:10,minEntriesPerDay:10,maxEntriesPerDay:20,minSettled:300,minProfitFactor:1.2,maxClosedDrawdownUsdc:10,startingCapital:100,fee:.001,slippage:.0005,exposure:1});
function assess(r){
 const reasons=[];
 if(r.days!==30)reasons.push("NOT_30_DAYS");
 if(!Number.isFinite(r.net)||r.net<target.return30dPct)reasons.push("NET_BELOW_10");
 if(!Number.isFinite(r.entriesPerDay)||r.entriesPerDay<target.minEntriesPerDay||r.entriesPerDay>target.maxEntriesPerDay)reasons.push("FREQUENCY");
 if(!Number.isFinite(r.settled)||r.settled<target.minSettled)reasons.push("SAMPLE");
 if(!Number.isFinite(r.profitFactor)||r.profitFactor<target.minProfitFactor)reasons.push("PROFIT_FACTOR");
 if(!Number.isFinite(r.drawdown)||r.drawdown>target.maxClosedDrawdownUsdc)reasons.push("DRAWDOWN");
 return {passed:reasons.length===0,reasons,liveApproved:false};
}
module.exports={target,assess};
