import test from "node:test";
import assert from "node:assert/strict";
import { OCG_MESSAGE } from "./ocgcore-protocol.mjs";
import { encodeOcgcoreSelectionResponse as encode } from "./ocgcore-response-encoder.mjs";

const req=(opcode,prompt)=>({decoded:true,opcode,prompt});
const i32=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getInt32(0,true);

test("encodes yes/no, option, position and chain responses as signed 32-bit values",()=>{
 assert.equal(i32(encode(req(OCG_MESSAGE.SELECT_YESNO,{}),{value:true})),1);
 assert.equal(i32(encode(req(OCG_MESSAGE.SELECT_EFFECTYN,{}),{value:false})),0);
 assert.equal(i32(encode(req(OCG_MESSAGE.SELECT_OPTION,{options:[1,2]}),{index:1})),1);
 assert.equal(i32(encode(req(OCG_MESSAGE.SELECT_POSITION,{positions:[1,4]}),{position:4})),4);
 assert.equal(i32(encode(req(OCG_MESSAGE.SELECT_CHAIN,{candidates:[{},{}],canPass:true}),{pass:true})),-1);
 assert.throws(()=>encode(req(OCG_MESSAGE.SELECT_CHAIN,{candidates:[{}],canPass:false}),{pass:true}),/forced/);
});

test("encodes bounded candidate index lists and cancellation",()=>{
 const r=req(OCG_MESSAGE.SELECT_CARD,{kind:"card_selection",candidates:[{},{},{}],min:1,max:2,cancelable:false});
 const b=encode(r,{indices:[0,2]});
 const v=new DataView(b.buffer);
 assert.equal(v.getInt32(0,true),0); assert.equal(v.getUint32(4,true),2);
 assert.equal(v.getUint32(8,true),0); assert.equal(v.getUint32(12,true),2);
 assert.throws(()=>encode(r,{indices:[0,0]}),/Duplicate/);
 assert.throws(()=>encode(r,{indices:[0,1,2]}),/bounds/);
 assert.throws(()=>encode(r,{cancel:true}),/does not permit/);
});

test("encodes idle and battle command packed type/index values",()=>{
 const idle=req(OCG_MESSAGE.SELECT_IDLECMD,{actions:{summon:[{}],specialSummon:[],reposition:[],monsterSet:[],spellSet:[],activatable:[{}]},phaseChoices:{toBattlePhase:true,toEndPhase:false},shuffleHand:false});
 assert.equal(i32(encode(idle,{action:"summon",index:0})),0);
 assert.equal(i32(encode(idle,{action:"activate",index:0})),5);
 assert.equal(i32(encode(idle,{action:"battlePhase"})),6);
 assert.throws(()=>encode(idle,{action:"shuffleHand"}),/not offered/);
 const battle=req(OCG_MESSAGE.SELECT_BATTLECMD,{actions:{activatable:[],attackable:[{}]},phaseChoices:{toMain2:true,toEndPhase:false}});
 assert.equal(i32(encode(battle,{action:"attack",index:0})),1);
 assert.equal(i32(encode(battle,{action:"main2"})),2);
});

test("encodes placement triples and rejects forbidden slots",()=>{
 const r=req(OCG_MESSAGE.SELECT_PLACE,{count:1,candidates:[{controller:0,location:4,sequence:2}]});
 assert.deepEqual([...encode(r,{slots:[{controller:0,location:4,sequence:2}]})],[0,4,2]);
 assert.throws(()=>encode(r,{slots:[{controller:0,location:4,sequence:1}]}),/not available/);
});

test("encodes exact counter distribution using signed 16-bit values",()=>{
 const r=req(OCG_MESSAGE.SELECT_COUNTER,{count:3,candidates:[{availableCounters:2},{availableCounters:4}]});
 const b=encode(r,{amounts:[2,1]}); const v=new DataView(b.buffer);
 assert.equal(v.getInt16(0,true),2); assert.equal(v.getInt16(2,true),1);
 assert.throws(()=>encode(r,{amounts:[2,2]}),/requested total/);
 assert.throws(()=>encode(r,{amounts:[3,0]}),/exceeds/);
});

test("encodes sort permutations and cancellation",()=>{
 const r=req(OCG_MESSAGE.SORT_CHAIN,{cards:[{},{},{}]});
 assert.deepEqual([...encode(r,{order:[2,0,1]})],[2,0,1]);
 assert.deepEqual([...encode(r,{cancel:true})],[255]);
 assert.throws(()=>encode(r,{order:[0,0,2]}),/permutation/);
});

test("encodes select/unselect response as a single combined-list index",()=>{
 const r=req(OCG_MESSAGE.SELECT_UNSELECT_CARD,{kind:"select_unselect_card",finishable:true,cancelable:false,selectable:[{}],unselectable:[{},{}]});
 const b=encode(r,{index:2}); const v=new DataView(b.buffer);
 assert.equal(v.getInt32(0,true),1); assert.equal(v.getUint32(4,true),2);
 assert.equal(i32(encode(r,{cancel:true})),-1);
 assert.throws(()=>encode({...r,prompt:{...r.prompt,finishable:false}},{cancel:true}),/does not permit/);
});
