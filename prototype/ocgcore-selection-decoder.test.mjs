import test from "node:test";
import assert from "node:assert/strict";
import { OCG_MESSAGE } from "./ocgcore-protocol.mjs";
import { decodeOcgcoreSelectionMessage } from "./ocgcore-selection-decoder.mjs";

function bytes(write) {
  const out = [];
  const u8 = n => out.push(n & 255);
  const u16 = n => { u8(n); u8(n >>> 8); };
  const u32 = n => { for (let i=0;i<4;i++) u8(n >>> (8*i)); };
  const u64 = n => { let v=BigInt(n); for(let i=0;i<8;i++){u8(Number(v & 255n));v >>= 8n;} };
  const loc = (controller, location, sequence, position) => {u8(controller);u8(location);u32(sequence);u32(position);};
  write({u8,u16,u32,u64,loc});
  return Uint8Array.from(out);
}
const msg=(opcode,payload)=>({opcode,payload,name:"TEST"});

test("decodes effect yes/no and card location", () => {
  const payload=bytes(({u8,u32,u64,loc})=>{u8(1);u32(12345);loc(1,4,2,1);u64(987654321);});
  const result=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_EFFECTYN,payload));
  assert.deepEqual(result.prompt,{kind:"effect_yes_no",player:1,card:{code:12345,controller:1,location:4,sequence:2,position:1},description:987654321,options:[false,true]});
});

test("decodes chain candidates and forced/pass state", () => {
  const payload=bytes(({u8,u32,u64,loc})=>{u8(0);u8(2);u8(1);u32(11);u32(22);u32(1);u32(777);loc(1,4,0,1);u64(333);u8(2);});
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_CHAIN,payload)).prompt;
  assert.equal(p.kind,"chain"); assert.equal(p.forced,true); assert.equal(p.canPass,false);
  assert.equal(p.candidates[0].description,333); assert.equal(p.candidates[0].code,777);
});

test("decodes card selection bounds and candidates", () => {
  const payload=bytes(({u8,u32,loc})=>{u8(0);u8(1);u32(1);u32(2);u32(2);u32(100);loc(0,2,3,1);u32(200);loc(1,4,1,2);});
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_CARD,payload)).prompt;
  assert.equal(p.min,1); assert.equal(p.max,2); assert.equal(p.candidates.length,2);
  assert.equal(p.candidates[1].controller,1);
});

test("decodes tribute release values", () => {
  const payload=bytes(({u8,u32})=>{u8(0);u8(0);u32(1);u32(2);u32(1);u32(555);u8(0);u8(4);u32(1);u8(2);});
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_TRIBUTE,payload)).prompt;
  assert.equal(p.kind,"tribute_selection"); assert.equal(p.candidates[0].releaseParam,2);
  assert.equal(p.candidates[0].sequence,1);
});

test("decodes idle command groups and phase choices", () => {
  const payload=bytes(({u8,u32,u64})=>{
    u8(0);
    const group=(cards,width="u32")=>{u32(cards.length);for(const c of cards){u32(c[0]);u8(c[1]);u8(c[2]);if(width==="u8")u8(c[3]);else u32(c[3]);}};
    group([[11,0,2,0]]); group([]); group([[12,0,4,1]],"u8"); group([]); group([[13,0,3,2]]);
    u32(1);u32(14);u8(0);u8(4);u32(1);u64(4);u8(1);u8(1);u8(0);u8(1);
  });
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_IDLECMD,payload)).prompt;
  assert.equal(p.actions.summon[0].code,11);
  assert.equal(p.actions.reposition[0].sequence,1);
  assert.equal(p.actions.activatable[0].description,4);
  assert.deepEqual(p.phaseChoices,{toBattlePhase:true,toEndPhase:false});
  assert.equal(p.shuffleHand,true);
});

test("decodes battle commands including direct attack eligibility", () => {
  const payload=bytes(({u8,u32,u64})=>{
    u8(1);u32(0);u32(1);u32(22);u8(0);u8(4);u8(2);u8(1);u8(1);u8(0);
  });
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_BATTLECMD,payload)).prompt;
  assert.equal(p.actions.attackable[0].directAttackable,true);
  assert.deepEqual(p.phaseChoices,{toMain2:true,toEndPhase:false});
});

test("rejects malformed and truncated payloads rather than returning partial candidates", () => {
  assert.throws(()=>decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_CHAIN,Uint8Array.from([0,1]))),RangeError);
  const extra=bytes(({u8,u64})=>{u8(0);u64(1);u8(9);});
  assert.throws(()=>decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_YESNO,extra)),RangeError);
});

test("preserves unimplemented selection types as opaque data", () => {
  const payload=Uint8Array.from([1,2,3]);
  const result=decodeOcgcoreSelectionMessage(msg(250,payload));
  assert.equal(result.decoded,false);
  assert.deepEqual(result.rawPayload,payload);
});

test("decodes placement mask into available physical zones without exposing forbidden slots", () => {
  const payload=bytes(({u8,u32})=>{u8(0);u8(1);u32(1);});
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_PLACE,payload)).prompt;
  assert.equal(p.kind,"place_selection");
  assert.equal(p.count,1);
  assert.equal(p.candidates.some(slot=>slot.controller===0 && slot.location===4 && slot.sequence===0),false);
  assert.equal(p.candidates.some(slot=>slot.controller===0 && slot.location===4 && slot.sequence===1),true);
  assert.equal(p.candidates.some(slot=>slot.controller===1 && slot.location===4 && slot.sequence===0),true);
});

test("decodes counter allocation amounts and card capacities", () => {
  const payload=bytes(({u8,u16,u32})=>{u8(1);u16(0x1001);u16(3);u32(1);u32(99);u8(0);u8(4);u8(2);u16(5);});
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_COUNTER,payload)).prompt;
  assert.equal(p.counterType,0x1001); assert.equal(p.count,3);
  assert.equal(p.candidates[0].availableCounters,5);
});

test("decodes sum-selection mandatory and optional cards", () => {
  const payload=bytes(({u8,u32,loc})=>{
    u8(0);u8(0);u32(8);u32(1);u32(2);u32(1);u32(10);loc(0,4,0,1);u32(3);
    u32(1);u32(20);loc(1,4,1,1);u32(5);
  });
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_SUM,payload)).prompt;
  assert.equal(p.target,8); assert.equal(p.mustSelect[0].sumParam,3);
  assert.equal(p.candidates[0].sumParam,5);
});

test("decodes select/unselect candidate groups and sort prompts", () => {
  const payload=bytes(({u8,u32,loc})=>{
    u8(0);u8(1);u8(0);u32(1);u32(2);u32(1);u32(30);loc(0,4,0,1);
    u32(1);u32(31);loc(1,4,1,1);
  });
  const p=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SELECT_UNSELECT_CARD,payload)).prompt;
  assert.equal(p.finishable,true); assert.equal(p.selectable[0].code,30);
  assert.equal(p.unselectable[0].code,31);
  const sorted=bytes(({u8,u32})=>{u8(1);u32(1);u32(42);u8(0);u32(4);u32(2);});
  const s=decodeOcgcoreSelectionMessage(msg(OCG_MESSAGE.SORT_CHAIN,sorted)).prompt;
  assert.equal(s.kind,"sort_chain"); assert.equal(s.cards[0].location,4);
});
