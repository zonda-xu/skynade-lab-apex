const test=require("node:test");
const assert=require("node:assert/strict");
require("../src/gamepad.js");
const pad=globalThis.SkyGamepad;
const settings=pad.options();
function device(index=0,id="Steam Virtual Gamepad"){
  return {mapping:"standard",connected:true,id,index,axes:[0,0,0,0],
    buttons:Array.from({length:17},()=>({value:0,pressed:false}))};
}
test("right stick preserves small Steam outputs, radial curve and separate turn rates",()=>{
  const low=pad.stick(0.012,0,settings.deadzone/100,settings.curve);
  assert.equal(low.x,0.012);
  assert.deepEqual(pad.stick(0.02,0.03,0.05),{x:0,y:0});
  const diagonal=pad.stick(1,1,0,1);
  assert.ok(Math.abs(Math.hypot(diagonal.x,diagonal.y)-1)<1e-10);
  assert.equal(pad.stick(0.5,0,0,2).x,0.25);
  for(const fps of [30,60,144]){
    const step=pad.lookDelta({x:0.5,y:-0.5},settings,1/fps);
    assert.ok(Math.abs(step.yaw*fps-120)<1e-9);
    assert.ok(Math.abs(step.pitch*fps-90)<1e-9);
  }
});
test("one trigger press/release; held or disconnected buttons cannot silently fire",()=>{
  const reader=pad.create(),gamepad=device();
  const sample=(enabled=true)=>reader.sample([gamepad],settings,enabled).changes;
  const trigger=gamepad.buttons[7];
  trigger.value=1;
  assert.deepEqual(sample(),[]);
  trigger.value=0;sample();
  trigger.value=0.7;
  assert.deepEqual(sample(),[{action:"fire",down:true}]);
  trigger.value=0.48;assert.deepEqual(sample(),[]);
  trigger.value=0.25;assert.deepEqual(sample(),[{action:"fire",down:false}]);
  trigger.value=1;sample();reader.rearm();
  assert.deepEqual(sample(),[]);
  sample(false);trigger.value=0;
  assert.deepEqual(sample(),[]);
  gamepad.buttons[0].pressed=true;
  assert.deepEqual(sample(),[{action:"jump",down:true}]);
  const lost=reader.sample([],settings,true);
  assert.equal(lost.lost,true);
  assert.deepEqual(lost.changes,[]);
  assert.deepEqual(sample(),[]);
});
test("polls one selected device and ignores unmapped physical devices",()=>{
  const reader=pad.create(),physical=device(0,"DualSense"),steam=device(1);
  physical.mapping="";
  const pads=[physical,steam];
  let frame=reader.sample(pads,settings,true);
  assert.equal(frame.selected,steam);
  physical.mapping="standard";
  physical.axes[2]=1;
  assert.equal(reader.sample(pads,settings,true).look.x,0);
  frame=reader.sample(pads,{...settings,device:"0:DualSense"},true);
  assert.equal(frame.selected,physical);
  assert.equal(frame.look.x,1);
  assert.equal(frame.lost,true);
  assert.equal(reader.sample(pads,{...settings,device:"off"},true).selected,undefined);
});
test("a manually selected Steam device survives a browser slot change",()=>{
  const reader=pad.create(),steam=device(2),wanted={...settings,device:"1:Steam Virtual Gamepad"};
  assert.equal(reader.sample([device(0,"DualSense"),steam],wanted,true).selected,steam);
});
