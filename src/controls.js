"use strict";
(() => {
  const actions = {
    forward: ["前进", "KeyW"], back: ["后退", "KeyS"], left: ["向左移动", "KeyA"], right: ["向右移动", "KeyD"],
    sprint: ["疾跑", "ShiftLeft", "ShiftRight"], crouch: ["蹲下／滑铲", "KeyC", "Control"],
    jump: ["跳跃", "Space"], fire: ["瞄准／投掷", "Mouse0"], ping: ["标点／标点轮盘", "Mouse1"],
    retry: ["重试点位", "KeyR"], next: ["下个点位", "KeyN"], pause: ["暂停", "Escape"]
  };
  const names = {Mouse0:"鼠标左键",Mouse1:"鼠标中键",Mouse2:"鼠标右键",Mouse3:"鼠标侧键 1",Mouse4:"鼠标侧键 2",WheelUp:"滚轮上",WheelDown:"滚轮下",
    Space:"空格",ShiftLeft:"LShift",ShiftRight:"RShift",Control:"Ctrl",ControlLeft:"LCtrl",ControlRight:"RCtrl",AltLeft:"LAlt",AltRight:"RAlt",
    Escape:"Esc",ArrowUp:"↑",ArrowDown:"↓",ArrowLeft:"←",ArrowRight:"→",Backquote:"~",BracketLeft:"[",BracketRight:"]",Minus:"-",Equal:"=",Comma:",",Period:".",Slash:"/"};
  const label = code => names[code] || (code ? code.replace(/^(Key|Digit)/,"") : "未绑定");
  const valid = code => typeof code==="string" && /^(?:Key[A-Z]|Digit\d|F(?:[1-9]|1[0-9]|2[0-4])|Numpad\w+|Arrow(?:Up|Down|Left|Right)|(?:Shift|Control|Alt)(?:Left|Right)?|Mouse[0-4]|Wheel(?:Up|Down)|Space|Tab|Enter|Escape|CapsLock|Backquote|BracketLeft|BracketRight|Minus|Equal|Comma|Period|Slash|Backslash|Quote|Semicolon|Home|End|PageUp|PageDown|Insert|Intl\w+)$/.test(code);
  const matches = (bound,code) => !!bound && !!code && (bound===code || bound==="Control"&&/^Control(Left|Right)$/.test(code) || code==="Control"&&/^Control(Left|Right)$/.test(bound));
  function bindings(saved) {
    const result={}, used=[];
    for(const [id,def] of Object.entries(actions)){
      const slots=Array.isArray(saved?.[id])?saved[id]:def.slice(1);
      result[id]=[0,1].map(i=>{
        const v=slots[i];if(!valid(v)||used.some(k=>matches(k,v)))return null;
        used.push(v);return v;
      });
    }
    return result;
  }
  function owner(map,code){
    for(const [id,slots] of Object.entries(map)){const slot=slots.findIndex(v=>matches(v,code));if(slot!==-1)return {id,slot};}
    return null;
  }
  function assign(map,id,slot,code){
    if(!actions[id]||slot<0||slot>1||code&&!valid(code)||code==="Escape"&&id!=="pause")return false;
    if(matches(map[id][slot],code))return true;
    const from=owner(map,code),previous=map[id][slot];
    if(from)map[from.id][from.slot]=previous==="Escape"&&from.id!=="pause"?null:previous;
    map[id][slot]=code;return true;
  }
  const moveKeys={forward:"KeyW",back:"KeyS",left:"KeyA",right:"KeyD",crouch:"KeyC"};
  function input(){
    const sources=new Map(),moving=new Set();let latched=false,stickForward=false;
    function held(id){for(const action of sources.values())if(action===id)return true;return false;}
    function down(source,id,mode,canRun){
      if(sources.has(source))return false;
      const first=!held(id);sources.set(source,id);
      if(!first)return false;
      if(moveKeys[id])moving.add(moveKeys[id]);
      if(id==="sprint"&&mode==="toggle"&&canRun&&!held("crouch")&&!held("back"))latched=true;
      if(id==="crouch"||id==="back")latched=false;
      return true;
    }
    function up(source){
      const id=sources.get(source);sources.delete(source);
      if(!id||held(id))return null;
      if(moveKeys[id])moving.delete(moveKeys[id]);
      if(!stickForward&&(id==="forward"||id==="sprint"&&!held("forward")))latched=false;
      return id;
    }
    function movement(mode,canRun,stickY=0){
      stickForward=stickY<0;
      if(!canRun||held("back")||stickY>0||held("crouch")||!stickForward&&!held("forward")&&!held("sprint"))latched=false;
      if(canRun&&(mode==="hold"?held("sprint"):latched))moving.add("ShiftLeft");else moving.delete("ShiftLeft");
      return moving;
    }
    return {down,up,held,movement,interrupt:()=>{latched=false;},clear:()=>{sources.clear();moving.clear();latched=false;stickForward=false;}};
  }
  function bindMouse(target,playingSurface,onDown,onUp){
    // DOM button numbers and the buttons bit mask swap the middle and right buttons.
    const masks=[1,4,2,8,16];
    let held=0;
    function press(event){
      const mask=masks[event.button];
      if(!mask||(held&mask)||!playingSurface(event))return;
      event.preventDefault();
      held|=mask;
      onDown("Mouse"+event.button);
    }
    function release(button){
      const mask=masks[button];
      if(!(held&mask))return;
      held&=~mask;
      onUp("Mouse"+button);
    }
    function reconcile(buttons){
      if(typeof buttons!=="number"||!(held&~buttons))return;
      for(let button=0;button<masks.length;button++)if(!(buttons&masks[button]))release(button);
    }
    function pointer(event){
      if(event.pointerType!=="mouse")return;
      const mask=masks[event.button]||0;
      if(event.type==="pointerdown"){
        // A new physical press also closes an old contact whose release went outside the window.
        reconcile(event.buttons&~mask);
        press(event);
      }else if(event.type==="pointerup"){
        release(event.button);
        reconcile(event.buttons);
      }else{
        reconcile(event.buttons);
        // In a chord, a button change can arrive as pointermove.
        if(mask&&(event.buttons&mask))press(event);
      }
    }
    for(const name of ["pointerdown","pointerup","pointermove"])target.addEventListener(name,pointer,true);
    target.addEventListener("mousedown",e=>{if(!e.sourceCapabilities?.firesTouchEvents)press(e);},true);
    target.addEventListener("mouseup",e=>{
      if(e.sourceCapabilities?.firesTouchEvents)return;
      release(e.button);reconcile(e.buttons);
    },true);
    target.addEventListener("mousemove",e=>{
      if(!e.sourceCapabilities?.firesTouchEvents)reconcile(e.buttons);
    },true);
    return ()=>{held=0;};
  }
  function editor(body,settings,onChange){
    const abort=new AbortController(),listen=(name,fn,opts={})=>window.addEventListener(name,fn,{capture:true,signal:abort.signal,...opts});
    const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt)e.textContent=txt;return e;};
    const button=txt=>{const b=node("button","",txt);b.type="button";return b;};
    let recording=null,swallowClick=false;
    const head=node("div","sprint-setting"),modes=node("div","sprint-modes");
    modes.setAttribute("role","group");modes.setAttribute("aria-label","疾跑控制");
    head.append(node("strong","","疾跑控制"),modes);
    const description=node("div","sprint-copy"),grid=node("div","bind-grid"),foot=node("div","bind-footer");
    const status=node("p","bind-status"),reset=button("恢复默认");status.setAttribute("role","status");reset.className="bind-reset";
    const idleText="点击键位后按新键，可用鼠标或滚轮。Esc 取消，Delete 清除。";
    const cells=[];
    const modeButtons=[["toggle","按下"],["hold","按住"]].map(([value,text])=>{
      const b=button(text);modes.append(b);b.onclick=()=>{settings.sprintMode=value;onChange();paint();};return [value,b];
    });
    function paint(message){
      for(const [value,b] of modeButtons)b.setAttribute("aria-pressed",String(value===settings.sprintMode));
      description.replaceChildren();
      const run=settings.bindings.sprint.filter(Boolean).map(label)[0]||"疾跑键";
      for(const [a,b] of [["按下：按下","时启动疾跑，一直持续到中断动作：停止移动、攻击、使用瞄准镜瞄准或使用装备。"],["按住：疾跑仅在按住","时保持。"]]){
        const line=node("p");line.append(a,node("kbd","",run),b);description.append(line);
      }
      for(const cell of cells){
        const {id,slot,b}=cell,code=settings.bindings[id][slot];
        b.textContent=recording===cell?"等待输入…":label(code);b.dataset.listening=String(recording===cell);
        b.dataset.unbound=String(!code);b.setAttribute("aria-label",actions[id][0]+(slot?"备用键":"主键")+" · "+b.textContent);
      }
      status.textContent=message||(recording?"按下要绑定的键或鼠标按键。":idleText);
    }
    for(const [id,def] of Object.entries(actions)){
      const row=node("div","binding-row");row.append(node("span","",def[0]));
      for(let slot=0;slot<2;slot++){
        const b=button(""),cell={id,slot,b};cells.push(cell);row.append(b);
        b.onclick=()=>{recording=cell;paint();};
      }
      grid.append(row);
    }
    reset.onclick=()=>{settings.bindings=bindings();settings.sprintMode="toggle";recording=null;onChange();paint("已恢复默认键位和疾跑模式。");};
    foot.append(status,reset);body.append(head,description,grid,foot);paint();
    function consume(e){e.preventDefault();e.stopImmediatePropagation();}
    function finish(code){
      const {id,slot,b}=recording;
      const before=owner(settings.bindings,code);
      if(!assign(settings.bindings,id,slot,code)){paint("该键无法绑定，请换一个键。");return;}
      recording=null;onChange();
      const changed=before&&(before.id!==id||before.slot!==slot);
      paint(changed?"已将"+label(code)+"改为「"+actions[id][0]+"」，原键位也已更新。":undefined);
      b.focus({preventScroll:true});
    }
    listen("keydown",e=>{
      if(!recording)return;consume(e);if(e.repeat||e.isComposing)return;
      if(e.code==="Escape"){recording=null;paint();return;}
      finish(["Delete","Backspace"].includes(e.code)?null:e.code);
    });
    listen("mousedown",e=>{
      swallowClick=false;if(!recording)return;consume(e);swallowClick=true;finish("Mouse"+e.button);
    });
    for(const name of ["mouseup","click","auxclick","contextmenu"])listen(name,e=>{if(swallowClick)consume(e);});
    listen("wheel",e=>{if(!recording||!e.deltaY)return;consume(e);finish(e.deltaY<0?"WheelUp":"WheelDown");},{passive:false});
    return ()=>abort.abort();
  }
  globalThis.SkyControls={actions,bindings,owner,assign,valid,label,input,bindMouse,editor};
})();
