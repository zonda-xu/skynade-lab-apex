"use strict";
(() => {
  // Standard Gamepad layout (Xbox labels). Steam owns the sensor and its conversion.
  const actions = [[9,"pause"],[14,"retry"],[15,"next"],[7,"fire"],[0,"jump"],[1,"crouch"],[5,"ping"],[10,"sprint"]];
  const fields = [
    ["yaw","水平满推转速（°/秒）",240,1,1440,1],
    ["pitch","垂直满推转速（°/秒）",180,1,1440,1],
    ["deadzone","右摇杆死区（%）",0,0,50,0.1],
    ["curve","右摇杆曲线指数（1 为线性）",1,0.25,4,0.05]
  ];
  function options(saved) {
    const settings = {device: typeof saved?.device === "string" ? saved.device : "auto"};
    for (const [key,,fallback,min,max] of fields) {
      const value = saved?.[key];
      settings[key] = Number.isFinite(value) ? Math.max(min,Math.min(max,value)) : fallback;
    }
    return settings;
  }
  function stick(x,y,deadzone,exponent=1) {
    x=Number.isFinite(x)?x:0;
    y=Number.isFinite(y)?y:0;
    const radius=Math.hypot(x,y);
    if(radius<=deadzone)return {x:0,y:0};
    const amount=((Math.min(1,radius)-deadzone)/(1-deadzone))**exponent;
    return {x:amount*x/radius,y:amount*y/radius};
  }
  function lookDelta(look,settings,dt) {
    return {yaw:look.x*settings.yaw*dt,pitch:-look.y*settings.pitch*dt};
  }
  function buttonsOf(pad,previous) {
    let mask=0;
    for(const [index] of actions){
      const button=pad.buttons[index];
      if(!button)continue;
      // Hysteresis on the analog trigger avoids repeated releases near its threshold.
      const pressed=index===7&&Number.isFinite(button.value)
        ? button.value>=(previous&(1<<index)?0.35:0.55)
        : button.pressed;
      if(pressed)mask|=1<<index;
    }
    return mask;
  }
  const supported=pad=>pad&&pad.connected!==false&&pad.mapping==="standard";
  function deviceKey(pad) {return pad.index+":"+pad.id;}
  function create() {
    let key=null,previous=0,armed=false;
    function sample(pads,settings,enabled) {
      const standard=Array.from(pads).filter(supported);
      let selected;
      if(settings.device==="auto")selected=standard.find(p=>deviceKey(p)===key)||standard[0];
      else if(settings.device!=="off"){
        selected=standard.find(p=>deviceKey(p)===settings.device);
        // Browsers can assign a new slot after reconnecting the same controller.
        if(!selected){
          const savedId=settings.device.slice(settings.device.indexOf(":")+1);
          const matches=standard.filter(p=>p.id===savedId);
          if(matches.length===1)selected=matches[0];
        }
      }
      const next=selected?deviceKey(selected):null;
      const changed=next!==key;
      const lost=key!==null&&changed;
      const current=selected?buttonsOf(selected,changed?0:previous):0;
      const changes=[];
      if(armed&&enabled&&!changed){
        for(const [index,action] of actions){
          const bit=1<<index;
          if((previous^current)&bit)changes.push({action,down:!!(current&bit)});
        }
      }
      previous=current;key=next;armed=enabled;
      const axes=enabled&&selected?selected.axes:[];
      return {selected,standard,lost,changes,move:stick(axes[0],axes[1],0.10),
        look:stick(axes[2],axes[3],settings.deadzone/100,settings.curve)};
    }
    return {sample,rearm(){armed=false;}};
  }
  function mount(fieldset,settings,save) {
    const doc=fieldset.ownerDocument;
    function field(name,label,element) {
      const row=doc.createElement("label");
      element.id="pad-"+name;row.htmlFor=element.id;row.textContent=label;row.append(element);
      fieldset.append(row);
    }
    const select=doc.createElement("select");
    field("device","输入设备",select);
    select.onchange=()=>{settings.device=select.value;save();};
    for(const [key,label,,min,max,step] of fields){
      const input=doc.createElement("input");
      Object.assign(input,{type:"number",min:String(min),max:String(max),step:String(step),value:String(settings[key])});
      input.onchange=()=>{
        const value=input.valueAsNumber;
        if(Number.isFinite(value))settings[key]=Math.max(min,Math.min(max,value));
        input.value=String(settings[key]);save();
      };
      field(key,label,input);
    }
    const status=doc.createElement("output"),notes=doc.createElement("p");
    notes.className="notes";
    notes.textContent="Steam 陀螺仪输出到右摇杆时使用以上参数；输出到鼠标时使用鼠标灵敏度，请点击开始训练以锁定鼠标。左摇杆移动，RT/R2 按住瞄准、松开投掷，A/× 跳跃，B/○ 蹲下，RB/R1 标点，按左摇杆疾跑，方向键左/右重试或换点，菜单键开始或暂停。";
    fieldset.append(status,notes);
    let lastList;
    return (frame,available)=>{
      const signature=JSON.stringify([available,frame.standard.map(deviceKey),settings.device,frame.selected?.index]);
      if(signature===lastList)return;
      lastList=signature;
      select.replaceChildren(new Option("自动选择标准手柄","auto"),new Option("仅键鼠输入","off"));
      for(const pad of frame.standard)select.add(new Option(pad.id+" · "+(pad.index+1),deviceKey(pad)));
      if(settings.device!=="auto"&&settings.device!=="off"&&!frame.selected){
        select.add(new Option("已选手柄未连接",settings.device));
      }
      select.value=frame.selected&&settings.device!=="auto"?deviceKey(frame.selected):settings.device;
      status.textContent=frame.selected?"已连接："+frame.selected.id:settings.device==="off"?"使用键鼠输入":
        available?"等待标准手柄。请在 Steam 中启动浏览器并按一下手柄按钮。":"此页面无法读取浏览器手柄输入。";
    };
  }
  globalThis.SkyGamepad={options,stick,lookDelta,create,mount};
})();
