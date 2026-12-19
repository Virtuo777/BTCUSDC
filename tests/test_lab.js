"use strict";
const A=require("node:assert/strict"),L=require("../research/lab.js");
A.equal(L.candidates.length,500);A.equal(new Set(L.candidates.map(c=>c.id)).size,500);
const snap={observed:1000,data:{orderbook:{value:{coverage_01pct:true,imbalance_pct:20}},news:{value:{items:[],errors:{}}}}};
A.deepEqual(L.contextFeatures(snap,999),{});A.equal(L.contextFeatures(snap,1000).book,20);A.equal(L.contextFeatures(snap,1000).news,0);A.deepEqual(L.contextFeatures(snap,1000000),{});
A.equal(L.contextFeatures({...snap,data:{news:{value:{items:[],errors:{feed:"unavailable"}}}}},1000).news,undefined);
console.log("LAB PASS: 500 unique configurations, no future context, missing-source abstention");
