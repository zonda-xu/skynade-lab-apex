"use strict";
(() => {
  const $=id=>document.getElementById(id),icon=n=>'<svg aria-hidden="true"><use href="#i-'+n+'"></use></svg>';
  const S=SkySim, R=SkyRender, W=SkyWorld, Q=SkyRound, d=S.data, M=S.maps, rad=S.rad, clamp=S.clamp;
  const B=SkyControls,P=SkyPing,input=B.input();
  const ids=Object.keys(M),stage=$("stage"),surface=$("surface"),enemyBar=$("enemy-bar");
  const aimAngle=$("aim-angle"),blastPoints=$("blast-points");
  const read=(k,fallback)=>{try{const v=JSON.parse(localStorage.getItem(k));return v??fallback;}catch{return fallback;}};
  const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{}};
  const options=read("skynade.options.v1",{});
  const settings={resolution:"auto",width:1920,height:1080,fit:"contain",fov:104,sens:1.5,map:"moon",shuffle:false,sound:true,highlight:true,...options};
  settings.highlight=settings.highlight!==false;
  const valid=(v,lo,hi,back)=>Number.isFinite(+v)?clamp(+v,lo,hi):back;
  settings.fov=valid(settings.fov,70,120,104);settings.sens=valid(settings.sens,.01,50,1.5);
  settings.width=valid(settings.width,320,7680,1920);settings.height=valid(settings.height,240,4320,1080);
  if(!ids.includes(settings.map))settings.map="moon";
  settings.bindings=B.bindings(settings.bindings);settings.sprintMode=settings.sprintMode==="hold"?"hold":"toggle";
  const persist=()=>save("skynade.options.v1",settings);
  settings.pad=SkyGamepad.options(settings.pad);
  const padReader=SkyGamepad.create();
  const showPadStatus=SkyGamepad.mount($("pad-settings"),settings.pad,persist);
  let padFrame=null;
  const keyLabel=id=>settings.bindings[id].filter(Boolean).map(B.label).join(" / ")||"未绑定";
  const firstKey=id=>B.label(settings.bindings[id].find(Boolean));
  function syncControls(){
    const hud=$("game-keys");hud.replaceChildren();
    for(const [name,text] of [[["forward","left","back","right"].map(firstKey).join(""),"移动"],[firstKey("crouch"),"蹲下 / 滑铲"],[firstKey("ping"),"标点"],[firstKey("pause"),"暂停"]]){
      const k=document.createElement("kbd");k.textContent=name;hud.append(k," "+text+"　");
    }
  }
  const renderer=R.create($("world")),canvas=renderer.canvas;
  const asset=n=>{const m=new R.Mesh();SkyViewmodel[n](m);return m.finish();};
  const frag=asset("projectile"),dummy=asset("dummy"),rig=SkyViewmodel.rig.create(R.Mesh,frag);
  const particle=new R.Mesh();particle.ell(0,0,0,1,.8,1,"#ffaf59",7,4);particle.finish();
  const smoke=new R.Mesh();smoke.ell(0,0,0,1,.85,.9,"#716a68",7,4);smoke.finish();
  const practice=SkyHistory.create(()=>notice("逐投记录未能保存。请检查浏览器存储空间和权限。"));
  function roundRecords(){
    const records=read("skynade.rounds.v1",[]);
    return Array.isArray(records)?records:[];
  }
  const deckByMap=new Map(),routesByRegion=new Map();let mapDeck=[],jumpQueued=false,pings=null,closeBindingEditor=null;
  let mode="lobby",scene=null,geometry=null,zone=null,actor=null,game=null;
  let angle=0,pitch=0,clock=0,accumulator=0,lastFrame=performance.now(),dirty=true;
  let locked=false,lockRequest=0,inputMode="等待进入训练",hintUntil=0,pointerDrag=null;
  let prediction=null,predictionKey="",noticeTimer=null;
  const size={cw:1,ch:1,aspect:1,displayW:1,displayH:1};
  function randomSeed(){const a=new Uint32Array(1);if(globalThis.crypto?.getRandomValues){crypto.getRandomValues(a);return a[0];}return Math.floor(Math.random()*4294967296);}
  function shuffled(items,avoid){
    const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
    if(a.length>1&&a[a.length-1]===avoid)[a[0],a[a.length-1]]=[a[a.length-1],a[0]];
    return a;
  }
  function nextVariant(id,chosen){
    if(!SkyCourses.available(id))return Math.floor(Math.random()*M[id].places.length);
    const active=scene?.id===id?scene.region:null;
    let regions=deckByMap.get(id);
    if(!regions){
      regions=shuffled(SkyCourses.regions(id),active).reverse();
      deckByMap.set(id,regions);
    }
    // Keep all other POIs ahead of the one just played, including after a manual choice.
    const key=chosen||regions[0];
    regions.splice(regions.indexOf(key),1);
    regions.push(key);
    let indices=routesByRegion.get(key);
    if(!indices?.length){
      const inRegion=SkyCourses.routes[id].map((r,i)=>i).filter(i=>SkyCourses.regionOf(id,i)===key);
      indices=shuffled(inRegion,active===key?scene.variant:-1);routesByRegion.set(key,indices);
    }
    return indices.pop();
  }
  function nextMap(){if(!mapDeck.length)mapDeck=shuffled(ids,scene?.id);return mapDeck.pop();}
  function notice(msg){$("notice").textContent=msg;$("notice").hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$("notice").hidden=true,2600);}
  const A=globalThis.SkyAudio;
  const wakeSound=()=>A.wake(settings.sound);
  function soundAt(event,pos,options={}){
    const from=eye(),dx=pos[0]-from[0],dy=pos[1]-from[1],dz=pos[2]-from[2],distance=Math.hypot(dx,dy,dz);
    A.play(event,{...options,distance,pan:distance>0?(dx*Math.cos(angle)+dz*Math.sin(angle))/distance:0});
  }
  function refreshLounge(){
    const m=M[scene.id],poi=scene.poi||m.poi,a=scene.spawn,b=scene.target;
    $("map-name").textContent=m.name;$("poi").textContent=poi;$("location").textContent=scene.place||m.places[scene.variant];
    $("library-current").textContent=m.name+" / "+poi;
    $("route-distance").textContent=Math.hypot(b[0]-a[0],b[2]-a[2]).toFixed(1);
    const rise=b[1]-a[1];$("route-rise").textContent=(rise>=.05?"+":"")+(Math.abs(rise)<.05?"0.0":rise.toFixed(1));
    $("route-guide").textContent=scene.guide;
    document.querySelectorAll(".map-card").forEach(c=>c.setAttribute("aria-pressed",String(c.dataset.id===scene.id)));
    $("shuffle").setAttribute("aria-pressed",String(settings.shuffle));
    $("sound").innerHTML=icon(settings.sound?"sound":"mute");$("sound").setAttribute("aria-label",settings.sound?"关闭声音":"开启声音");$("sound").title=settings.sound?"关闭声音":"开启声音";
  }
  function refreshLibrary(){
    const id=scene.id,region=scene.region,select=$("region-choice"),list=$("route-list");
    if(select.dataset.map!==id){
      select.replaceChildren(...SkyCourses.regions(id).map(key=>new Option(SkyCourses.poiFor(id,key).poi,key)));
      select.dataset.map=id;
    }
    select.value=region;
    if(list.dataset.region!==region){
      list.replaceChildren();list.dataset.region=region;
      SkyCourses.routes[id].forEach(([name],i)=>{
        if(SkyCourses.regionOf(id,i)!==region)return;
        const row=document.createElement("button"),num=document.createElement("span");
        row.className="route-row";row.type="button";row.dataset.variant=i;
        num.textContent=String(i+1).padStart(2,"0");row.append(num,name);
        row.onclick=()=>{chooseRoute(i);$("library-toggle").setAttribute("aria-expanded","false");};
        list.append(row);
      });
      $("route-count").textContent=list.children.length+" 个";
    }
    let active;
    for(const row of list.children){
      const selected=Number(row.dataset.variant)===scene.variant;row.setAttribute("aria-pressed",String(selected));
      if(selected)active=row;
    }
    if(active&&list.clientHeight){
      const frame=list.getBoundingClientRect(),row=active.getBoundingClientRect();
      if(row.top<frame.top)list.scrollTop+=row.top-frame.top;
      else if(row.bottom>frame.bottom)list.scrollTop+=row.bottom-frame.bottom;
    }
  }
  function chooseRoute(i){
    const pending=routesByRegion.get(SkyCourses.regionOf(scene.id,i)),index=pending?.indexOf(i)??-1;
    if(index>=0)pending.splice(index,1);
    createScene(scene.id,i);persist();
  }
  function createScene(id,variant,seed=randomSeed()){
    const next=S.scenario(id,variant,seed);
    const mesh=W.build(next,!renderer.gl),boundary=W.boundary(next);
    if(mesh!==geometry){renderer.delete(geometry);renderer.shadow(mesh);}renderer.delete(zone);
    scene=next;geometry=mesh;zone=boundary;
    settings.map=id;refreshLounge();refreshLibrary();dirty=true;
  }
  function reroll(){
    const id=settings.shuffle?nextMap():scene.id;
    createScene(id,nextVariant(id));persist();
  }
  function syncSettings(){
    $("resolution").value=settings.resolution;if(!$("resolution").value){settings.resolution="auto";$("resolution").value="auto";}
    $("res-width").value=settings.width;$("res-height").value=settings.height;$("fit").value=settings.fit;
    $("custom-res").hidden=settings.resolution!=="custom";$("fit-row").hidden=settings.resolution==="auto";
    $("fov").value=settings.fov;$("fov-val").textContent=settings.fov;$("fov").style.setProperty("--fill",((settings.fov-70)/50*100)+"%");
    $("sens").value=Number(settings.sens.toFixed(3)).toString();
    $("target-highlight").checked=settings.highlight;
  }
  function resize(){
    const rect=stage.getBoundingClientRect(),sw=Math.max(1,stage.clientWidth||rect.width),sh=Math.max(1,stage.clientHeight||rect.height);
    let aw=sw,ah=sh,cw,ch;
    if(mode!=="lobby"&&settings.resolution!=="auto"){
      const parsed=settings.resolution==="custom"?[settings.width,settings.height]:settings.resolution.split("×").map(Number);
      [cw,ch]=parsed;
      if(settings.fit!=="stretch"){const fit=Math.min(sw/cw,sh/ch);aw=cw*fit;ah=ch*fit;}
    }else{const ratio=Math.min(window.devicePixelRatio||1,2);cw=Math.round(sw*ratio);ch=Math.round(sh*ratio);}
    size.aspect=cw/ch;size.displayW=aw;size.displayH=ah;
    surface.style.setProperty("--enemy-bar-width",Math.max(24,aw/size.aspect*.14)+"px");
    surface.style.setProperty("--enemy-bar-height",Math.max(2,ah*.010)+"px");
    stage.style.setProperty("--render-w",aw+"px");stage.style.setProperty("--render-h",ah+"px");
    if(renderer.gl){const gl=renderer.gl,max=gl.getParameter(gl.MAX_VIEWPORT_DIMS);const f=Math.min(1,max[0]/cw,max[1]/ch);cw*=f;ch*=f;}
    else{const f=Math.min(1,Math.sqrt(460800/(cw*ch)));cw*=f;ch*=f;}
    size.cw=Math.max(2,Math.round(cw));size.ch=Math.max(2,Math.round(ch));
    if(canvas.width!==size.cw||canvas.height!==size.ch){canvas.width=size.cw;canvas.height=size.ch;}
    dirty=true;
  }
  const eye=()=>[actor.x,actor.y+actor.eye,actor.z];
  const camera=()=>({eye:eye(),yaw:angle,pitch,fov:S.verticalFov(settings.fov)});
  function loungeCam(s){
    return {eye:[s.spawn[0],s.spawn[1]+d.eye,s.spawn[2]],yaw:s.yaw,pitch:.068,fov:S.verticalFov(settings.fov)};
  }
  function makeCards(){
    const roots=$("map-list");
    for(const id of ids){
      const card=document.createElement("button");card.type="button";card.className="map-card";card.dataset.id=id;card.setAttribute("aria-pressed","false");card.style.setProperty("--mapbg",M[id].palette[0]);
      card.innerHTML='<img alt="" hidden><strong>'+M[id].name+'</strong><small>'+M[id].en+'</small>';
      const thumb=card.querySelector("img");thumb.src=SkyAtlas.maps[id].crop;thumb.hidden=false;
      card.onclick=()=>{settings.shuffle=false;mapDeck=[];if(scene.id!==id)createScene(id,nextVariant(id));refreshLounge();persist();};roots.appendChild(card);
    }
  }

  function renderLounge(){
    const cam=loungeCam(scene);renderer.begin(cam,scene.id,size.aspect);renderer.draw(geometry,[0,0,0],{ground:true});
    renderer.draw(dummy,scene.target);renderer.end();dirty=false;
  }
  function clearPreview(){prediction=null;predictionKey="";}
  function pose(){
    return {eye:eye(),yaw:angle,pitch,vx:actor.vx,vz:actor.vz};
  }
  function handState(worldFov){
    return {action:game.action,elapsed:game.actionClock,clock,aspect:size.aspect,worldFov,pitch,throwPitch:game.throwPitch,
      speed:Math.hypot(actor.vx,actor.vz),grounded:actor.onGround,sprint:actor.sprintBlend,duck:actor.duck,
      airTime:actor.sinceGround,landTime:actor.sinceLanding,releaseDuration:game.releaseDuration,drawDuration:d.draw,primeDuration:d.prime};
  }
  function inWorld(offset,basis,origin){
    return origin.map((n,i)=>n+offset[0]*basis.r[i]+offset[1]*basis.u[i]+offset[2]*basis.f[i]);
  }
  function drawArc(cam,hands){
    const current=pose(),seed=Q.shotSeed(game);
    const key=[seed,angle,pitch,...current.eye,current.vx,current.vz].join(",");
    if(key!==predictionKey){prediction=SkyAim.predict(scene,current,seed);predictionKey=key;}
    const hand=inWorld(SkyViewmodel.rig.aimOffset(hands,cam.fov),R.basis(cam),cam.eye);
    SkyAim.draw(renderer,cam,size.aspect,prediction,hand);
  }
  function drawGrenade(g,cam){
    let position=g.p;
    if(g.age<.065&&!g.bounces){
      const offset=SkyViewmodel.rig.releaseOffset(g.throwPitch,cam.fov),fade=(1-g.age/.065)**2;
      position=inWorld(offset.map(n=>n*fade),R.basis({yaw:g.launchYaw,pitch:g.launchPitch,fov:cam.fov}),g.p);
    }
    renderer.draw(frag,position,{quat:g.orientation});
  }
  function drawBlast(g,t){
    if(t<0||t>=.85||!g.particles)return;
    for(const part of g.particles){
      const pt=g.p.map((n,i)=>n+part.v[i]*t*(1.4-t*.7)+(i===1?-.9*t*t:0));
      pt[1]=Math.max(g.p[1]-.10,pt[1]);const smoky=part.kind===1;
      renderer.draw(smoky?smoke:particle,pt,{scale:smoky?(.16+t*.8)*part.r:Math.max(.025,(1-t*1.2)*part.r*.27),rot:part.v});
    }
  }
  function renderBlastPoints(cam){
    let visible=0;
    for(const grenade of game.projectiles){
      if(grenade.explodedAt===null)continue;
      const point=R.project(grenade.p,cam,size.aspect);
      if(!point||point[0]<0||point[0]>1||point[1]<0||point[1]>1)continue;
      let marker=blastPoints.children[visible++];
      if(!marker){
        marker=document.createElement("div");marker.className="blast-point";
        blastPoints.append(marker);
      }
      const [x,y,z]=grenade.p,[eyeX,eyeY,eyeZ]=cam.eye;
      const distance=Math.hypot(x-eyeX,y-eyeY,z-eyeZ);
      const diameter=clamp(120/distance,2.5,10);
      marker.style.left=point[0]*100+"%";marker.style.top=point[1]*100+"%";
      marker.style.setProperty("--blast-size",diameter+"px");
      marker.style.opacity=Q.trailOpacity(grenade,clock);
    }
    while(blastPoints.children.length>visible)blastPoints.lastElementChild.remove();
  }
  function placeEnemyBar(cam,tracked){
    const [x,y,z]=scene.target;
    const p=tracked&&R.project([x,y+1.84,z],cam,size.aspect);
    enemyBar.hidden=!p||p[0]<0||p[0]>1||p[1]<0||p[1]>1;
    if(enemyBar.hidden)return;
    enemyBar.style.left=p[0]*100+"%";enemyBar.style.top=p[1]*100+"%";
  }
  function rangeText(toss){
    const offset=toss?.offset;if(!offset)return "";
    const {depth,side,height}=offset;
    const metres=n=>Math.abs(n).toFixed(1)+" 米";
    const parts=[Math.abs(depth)<1?"前后距离合适":(depth>0?"扔远了 ":"扔近了 ")+metres(depth)];
    if(Math.abs(side)>=1)parts.push((side>0?"偏右 ":"偏左 ")+metres(side));
    if(height>=d.maxRadius&&Math.hypot(depth,side)<d.maxRadius)parts.push("空爆偏高 "+metres(height));
    return parts.join(" · ");
  }
  function renderHealth(){
    const target=game.target;
    enemyBar.style.setProperty("--enemy-shield",target.shield/100);
    enemyBar.style.setProperty("--enemy-health",target.health/100);
    $("shield-hp").textContent=target.shield;$("health-hp").textContent=target.health;
    $("shield-bar").style.transform="scaleX("+target.shield/100+")";$("health-bar").style.transform="scaleX("+target.health/100+")";
    $("throw-count").textContent="已投 "+game.shots+" 颗";
    const el=$("hit-readout"),last=game.lastFeedback,toss=game.lastToss;
    const hit=last&&clock-last.time<1.25&&(!toss||last.shot===toss.shot||last.time>=toss.time)?last:null;
    el.hidden=mode!=="play"||(!hit&&!toss);if(el.hidden)return;
    const shot=hit?.shot??toss.shot,matches=toss?.shot===shot;
    el.dataset.tone=hit?.type==="hit"?(hit.healthDamage?"health":"shield"):"miss";
    const report=[];
    if(hit?.type==="hit"){
      if(hit.shieldDamage)report.push((hit.shieldBroken?"碎甲":"护甲")+" −"+hit.shieldDamage);
      if(hit.healthDamage)report.push("生命 −"+hit.healthDamage);
      if(hit.killed)report.push("目标已击倒");
    }
    if(matches){
      if(toss.covered)report.push("掩体挡住了爆炸");
      const range=rangeText(toss);if(range)report.push(range);
    }
    if(!report.length)report.push("未命中");
    const message="第 "+shot+" 投　"+report.join(" · ");
    if(el.textContent!==message)el.textContent=message;
  }
  function renderGame(){
    const cam=camera();renderer.begin(cam,scene.id,size.aspect);renderer.draw(geometry,[0,0,0],{ground:true});
    renderer.draw(zone);if(!game.result||clock-game.result.time<.18)renderer.draw(dummy,scene.target);
    const tracked=mode==="play"&&!game.result;
    const showHighlight=tracked&&settings.highlight;
    const b=scene.target;
    const barVisible=tracked&&(showHighlight||!S.blocked(cam.eye,[b[0],b[1]+1.58,b[2]],scene.boxes,scene.surface));
    placeEnemyBar(cam,barVisible);
    const hands=handState(cam.fov),handPose=SkyViewmodel.rig.pose(rig,hands);
    for(const g of game.projectiles){if(!g.done)drawGrenade(g,cam);else drawBlast(g,clock-g.explodedAt);}
    for(const g of game.projectiles){
      const line=g.done?g.path:[...g.path,g.p];
      if(line.length>1)SkyAim.drawTrail(renderer,cam,size.aspect,line,Q.trailOpacity(g,clock));
    }
    if(tracked&&game.down)drawArc(cam,handPose);
    if(showHighlight)renderer.draw(dummy,scene.target,{overlay:true,highlight:"#ff8051"});
    SkyViewmodel.rig.draw(renderer,rig,hands,handPose);renderer.end();renderHealth();renderPing(cam,tracked);
    renderBlastPoints(cam);
    $("flash").style.opacity=String(clamp(.40-(clock-game.lastBlast)*2,0,.40));
    $("compass").textContent=String(Math.round((angle/rad%360+360)%360)%360).padStart(3,"0")+"°";
    const clientPitch=(-cam.pitch/rad).toFixed(2)+"°";
    if(aimAngle.textContent!==clientPitch)aimAngle.textContent=clientPitch;
    $("hud-phase").textContent=game.result?"目标已击倒":settings.highlight?"墙后高亮":"常规视野";
    const state={draw:"装备中",ready:"就绪",aim:game.throwRequested?"等待出手":game.actionClock<d.prime?"拔针中":"瞄准中",release:"出手中",launched:"准备下一颗"};
    $("ammo-text").textContent=Q.canPress(game)?"就绪":game.action==="ready"?"准备下一颗":state[game.action];
    $("input-hint").hidden=mode!=="play"||clock>hintUntil||!$("input-hint").textContent;
  }

  function showHint(msg,seconds=4){$("input-hint").textContent=msg;hintUntil=clock+seconds;}
  function dropInput(){padReader.rearm();padFrame=null;clearMouse();input.clear();jumpQueued=false;pointerDrag=null;if(pings)pings.press=null;}
  function unlock(){
    lockRequest++;navigator.keyboard?.unlock?.();
    if(document.pointerLockElement===canvas)document.exitPointerLock?.();
  }
  function lockPlayKeys(){
    if(mode==="play"&&document.fullscreenElement===stage&&navigator.keyboard?.lock){
      const codes=Object.values(settings.bindings).flat().filter(c=>c&&!/^(Mouse|Wheel)/.test(c));
      navigator.keyboard.lock([...new Set(codes.flatMap(c=>c==="Control"?["ControlLeft","ControlRight"]:[c]).filter(c=>c!=="Escape"))]).catch(()=>{});
    }
  }
  function captureControls(){
    captureMouse();
    if(document.fullscreenElement===stage){lockPlayKeys();return;}
    if(!matchMedia("(pointer:coarse)").matches&&document.fullscreenEnabled&&stage.requestFullscreen){
      stage.requestFullscreen().catch(()=>{});
    }
  }
  async function captureMouse(){
    const n=++lockRequest;canvas.focus({preventScroll:true});
    if(document.pointerLockElement===canvas){locked=true;return;}
    if(matchMedia("(pointer:coarse)").matches){inputMode="触屏拖动";showHint("拖动画面转身，按住投掷键瞄准。");return;}
    const fallback=()=>{if(n!==lockRequest||mode!=="play")return;inputMode="拖动模式";showHint("鼠标未锁定。拖动画面转身，按住"+firstKey("fire")+"瞄准，松开投掷。",6);};
    if(!canvas.requestPointerLock){fallback();return;}
    try{
      const req=canvas.requestPointerLock({unadjustedMovement:true});await req;
      if(n===lockRequest)inputMode=req?"原始鼠标输入":"浏览器鼠标输入";
    }catch(e){
      if(n!==lockRequest||mode!=="play")return;
      if(e?.name==="NotSupportedError"||e?.name==="TypeError"){
        try{await canvas.requestPointerLock();if(n===lockRequest){inputMode="浏览器鼠标输入";showHint("浏览器使用普通鼠标输入，系统加速可能影响转身距离。",4);}return;}catch{}
      }
      fallback();
    }
  }
  function startRound(){
    A.stop();wakeSound();A.play("draw");mode="play";clock=0;accumulator=0;lastFrame=performance.now();dropInput();clearPreview();
    actor=S.player(scene);angle=scene.yaw;pitch=1.5*rad;
    game=Q.create(scene.seed);pings=P.create();
    game.attempt=SkyHistory.session(scene);
    document.body.classList.add("in-game");$("game-modal").hidden=true;$("hud-map").textContent=M[scene.id].name+" · "+(scene.poi||M[scene.id].poi);
    showHint("按住"+firstKey("fire")+"瞄准，松开投掷。"+firstKey("ping")+"标点。",4);resize();renderGame();lastFrame=performance.now();captureControls();
  }
  function releaseFire(){if(mode==="play"){syncPlayTime(performance.now(),true);Q.release(game);}}
  function roundModal(isResult){
    const modal=$("game-modal");modal.hidden=false;enemyBar.hidden=true;
    const stats=$("round-stats");stats.replaceChildren();
    if(isResult){
      const r=game.result;$("round-title").textContent="击倒目标";
      const lastToss=game.lastToss?.shot===r.shot?rangeText(game.lastToss):"";
      $("round-info").textContent=[M[scene.id].name,scene.poi||M[scene.id].poi,scene.place,lastToss].filter(Boolean).join(" · ");
      const metrics=[["累计伤害",r.damage+" / 200"],["命中 / 投出",r.hitShots+" / "+r.shots],["用时",r.time.toFixed(1)+" s"],["最后命中距目标",r.distance.toFixed(1)+" m"]];
      stats.innerHTML='<div class="metric-row">'+metrics.map(([label,value])=>'<div><small>'+label+'</small><b>'+value+'</b></div>').join("")+'</div>';
      $("round-main").textContent="下一个场景  ["+firstKey("next")+"]";$("round-alt").textContent="重试原点位  ["+firstKey("retry")+"]";
    }else{
      $("round-title").textContent="训练已暂停";$("round-info").textContent=M[scene.id].name+" · "+(scene.poi||M[scene.id].poi)+" · "+(scene.place||M[scene.id].places[scene.variant]);
      $("round-main").textContent="继续训练";$("round-alt").textContent="重试原点位  ["+firstKey("retry")+"]";
    }
    $("round-main").focus({preventScroll:true});
  }
  function pause(){
    if(mode!=="play")return;
    if(game.result){finishRound();return;}
    mode="pause";dropInput();Q.cancelInput(game);
    A.pause();unlock();roundModal(false);renderGame();
  }
  function resume(){
    if(mode!=="pause")return;
    mode="play";lastFrame=performance.now();accumulator=0;$("game-modal").hidden=true;wakeSound();captureControls();
  }
  function finishRound(){
    mode="result";dropInput();unlock();roundModal(true);
  }
  function leave(){
    A.stop();mode="lobby";unlock();dropInput();clearPreview();$("world-ping").hidden=true;$("ping-wheel").hidden=true;document.body.classList.remove("in-game");$("game-modal").hidden=true;enemyBar.hidden=true;$("flash").style.opacity=0;
    blastPoints.replaceChildren();
    if(document.fullscreenElement===stage)document.exitFullscreen().catch(()=>{});
    resize();renderLounge();$("start").focus({preventScroll:true});
  }
  function feedback(event){
    if(event.type==="throw"||(event.type==="blast"&&event.outcome)){
      practice.write(SkyHistory.entryFor(game.attempt,event));
    }
    if(event.type==="bounce"){
      const h=event.hit;if(!h.rolling)soundAt("bounce",h.p,{material:h.material,speed:h.strength});return;
    }
    if(event.type==="blast"){
      const g=event.grenade,random=S.rng(scene.seed^Math.imul(g.id,9069));g.particles=[];
      for(let i=0;i<17;i++)g.particles.push({v:[(random()-.5)*7,.8+random()*5,(random()-.5)*7],r:.55+random(),kind:i%3===0?1:0});
      soundAt("blast",g.p);return;
    }
    if(event.type==="kill"){
      const r=event.result,records=roundRecords();
      records.unshift({id:scene.id,variant:scene.variant,poi:scene.poi,place:scene.place,damage:r.damage,maxDamage:200,
        shots:r.shots,hits:r.hitShots,distance:r.distance,time:r.time,at:Date.now()});
      records.length=Math.min(records.length,100);save("skynade.rounds.v1",records);return;
    }
    A.play(event.type,event);
  }
  function canSprint(){
    return !game?.result&&(game?.action==="ready"||game?.action==="draw"&&game.actionClock>=d.drawReady);
  }
  function startInput(source,action){
    if(!action||sheet.open||prefs.open||mode==="lobby")return;
    if(mode==="play"&&pings.press?.wheel&&action!=="ping"&&action!=="pause")return;
    if(mode!=="play"&&!["next","retry","pause"].includes(action))return;
    if(action==="fire"){
      syncPlayTime(performance.now(),true);
      if(mode!=="play"||game.result)return;
      if(!game.down&&!Q.canPress(game))return;
    }
    if(!input.down(source,action,settings.sprintMode,canSprint()))return;
    switch(action){
      case "fire":if(Q.press(game)){input.interrupt();A.play("pin");}break;
      case "jump":jumpQueued=true;break;
      case "ping":if(!game.result)P.down(pings,clock,scene,camera());break;
      case "pause":if(mode==="play")pause();else if(mode==="pause")resume();break;
      case "retry":startRound();break;
      case "next":reroll();startRound();break;
    }
  }
  function endInput(source){
    const action=input.up(source);
    if(mode!=="play")return;
    if(action==="fire")releaseFire();
    if(action==="ping")P.up(pings,clock);
  }
  const wheelNodes=P.entries.map(([type,name],i)=>{
    const e=document.createElement("span"),a=i*Math.PI/4;e.className="choice";e.textContent=name;
    e.style.left=(50+35*Math.sin(a))+"%";e.style.top=(50-35*Math.cos(a))+"%";$("ping-wheel").append(e);return e;
  });
  function renderPing(cam,visible){
    const wp=$("world-ping"),wheel=$("ping-wheel"),mark=pings?.marker,p=pings?.press;
    wp.hidden=!visible||!mark;wheel.hidden=!visible||!p?.wheel;
    if(!wp.hidden){
      const [x,y,edge,angle]=P.screen(mark,cam,size.aspect);
      wp.style.left=x*100+"%";wp.style.top=y*100+"%";wp.dataset.type=mark.type;wp.dataset.edge=String(edge);
      wp.style.setProperty("--dir",angle+"rad");$("ping-name").textContent=P.labels[mark.type];$("ping-meters").textContent=P.distance(mark,actor)+" 米";
    }
    if(!wheel.hidden)wheelNodes.forEach((n,i)=>n.classList.toggle("chosen",i===p.choice));
  }
  function moveActor(dt){
    if(mode==="play"&&!game.result){
      const wasMoving=Math.hypot(actor.vx,actor.vz)>.1;
      if(padFrame){
        const look=padFrame.look;
        if(pings.press?.wheel){
          P.turn(pings,look.x*300*dt,look.y*300*dt);
        }else{
          const delta=SkyGamepad.lookDelta(look,settings.pad,dt);
          turnRadians(delta.yaw*rad,delta.pitch*rad);
        }
      }
      const move=padFrame?.move;
      const keys=input.movement(settings.sprintMode,canSprint(),move?.y);
      S.move(actor,scene,keys,angle,dt,jumpQueued,move);jumpQueued=false;
      if(wasMoving&&actor.onGround&&Math.hypot(actor.vx,actor.vz)<.02)input.interrupt();
      if(actor.cue)A.play(actor.cue,{material:actor.groundMaterial,speed:Math.hypot(actor.vx,actor.vz),sprint:actor.sprintBlend>.8});
    }
  }
  function advance(dt){
    const events=Q.step(game,dt,scene,pose,moveActor);clock=game.time;
    for(const event of events)feedback(event);
    P.advance(pings,clock);
    if(mode==="play"&&game.result&&clock-game.result.time>=.65)finishRound();
  }
  function syncPlayTime(now,toInput=false){
    accumulator+=Math.max(0,now-lastFrame)/1000;
    lastFrame=Math.max(now,lastFrame);
    while(accumulator+1e-10>=d.step&&(mode==="play"||mode==="result"&&game.projectiles.length)){
      advance(d.step);accumulator-=d.step;
    }
    if(toInput&&accumulator>1e-9&&mode==="play"){advance(accumulator);accumulator=0;}
  }
  function pollGamepad(){
    let pads=[],available=typeof navigator.getGamepads==="function";
    if(available){
      try{pads=navigator.getGamepads();}catch{available=false;}
    }
    const enabled=!document.hidden&&document.hasFocus()&&!sheet.open&&!prefs.open;
    const frame=padReader.sample(pads,settings.pad,enabled);
    padFrame=frame;
    if(prefs.open)showPadStatus(frame,available);
    if(frame.lost&&mode==="play"){pause();return;}
    if(!enabled)return;
    for(const {action,down} of frame.changes){
      if(mode==="lobby"){
        if(action==="pause"&&down)startRound();
        return;
      }
      const initialMode=mode,initialGame=game;
      if(down)startInput("Pad:"+action,action);
      else endInput("Pad:"+action);
      if(mode!==initialMode||game!==initialGame)break;
    }
  }
  function loop(now){
    if(mode==="play"||mode==="result"&&game.projectiles.length)syncPlayTime(now);
    pollGamepad();
    if(mode==="play"||mode==="result"&&game.projectiles.length){
      renderGame();
    }else if(mode==="lobby"&&dirty)renderLounge();
    requestAnimationFrame(loop);
  }
  function turn(dx,dy){
    if(mode!=="play")return;
    const scale=d.sensitivityYaw*settings.sens*rad;
    turnRadians(dx*scale,-dy*scale);
  }
  function turnRadians(yawDelta,pitchDelta){
    angle=(angle+yawDelta)%(Math.PI*2);
    pitch=clamp(pitch+pitchDelta,-89*rad,89*rad);
  }
  document.addEventListener("fullscreenchange",()=>{
    if(document.fullscreenElement===stage)lockPlayKeys();
    else if(mode==="play")pause();
    resize();
  });
  document.addEventListener("pointerlockchange",()=>{
    const was=locked;locked=document.pointerLockElement===canvas;
    if(was&&!locked&&mode==="play")pause();
  });
  document.addEventListener("mousemove",e=>{
    if(mode!=="play")return;
    if(locked||pings.press?.wheel){if(!P.turn(pings,e.movementX||0,e.movementY||0)&&locked)turn(e.movementX||0,e.movementY||0);}
  });
  function playingSurface(event){
    const target=event.target;
    if(mode!=="play"||sheet.open||prefs.open||target?.closest?.("button,a,input,select,textarea,[role=button]"))return false;
    return document.pointerLockElement===canvas||(target instanceof Node&&stage.contains(target));
  }
  const clearMouse=B.bindMouse(window,playingSurface,
    code=>startInput(code,B.owner(settings.bindings,code)?.id),endInput);
  stage.addEventListener("pointerdown",e=>{
    if(!playingSurface(e))return;
    if(e.pointerType!=="mouse")e.preventDefault();
    if(!locked&&(e.pointerType!=="mouse"||e.button===0||e.button===2)){
      pointerDrag={id:e.pointerId,x:e.clientX,y:e.clientY};try{canvas.setPointerCapture(e.pointerId);}catch{}
    }
    if(e.pointerType==="pen")startInput("Pen","fire");
  });
  stage.addEventListener("auxclick",e=>{if(mode==="play")e.preventDefault();});
  canvas.addEventListener("pointermove",e=>{
    if(locked||!pointerDrag||pointerDrag.id!==e.pointerId)return;
    if(!pings?.press?.wheel)turn(e.clientX-pointerDrag.x,e.clientY-pointerDrag.y);
    pointerDrag.x=e.clientX;pointerDrag.y=e.clientY;
  });
  document.addEventListener("pointerup",e=>{
    if(e.pointerType==="pen")endInput("Pen");
    if(pointerDrag?.id===e.pointerId)pointerDrag=null;
  });
  canvas.addEventListener("pointercancel",()=>{pointerDrag=null;if(mode==="play")pause();});
  stage.addEventListener("contextmenu",e=>{if(playingSurface(e))e.preventDefault();});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)pause();});
  window.addEventListener("blur",()=>{if(mode==="play")pause();});
  window.addEventListener("keydown",e=>{
    if(mode==="lobby"||sheet.open||prefs.open||e.isComposing)return;
    const code=e.code,action=B.owner(settings.bindings,code)?.id;
    if(code==="Escape"&&mode==="play"){e.preventDefault();if(!e.repeat)pause();return;}
    if(mode==="play"&&(action||code==="Tab"||code.startsWith("Arrow")))e.preventDefault();
    if(!action||e.repeat||e.metaKey)return;
    if((mode!=="play"||action==="next"||action==="retry")&&(e.ctrlKey||e.altKey||e.shiftKey)&&! /^(Control|Shift|Alt)/.test(code))return;
    if(mode==="play"||["retry","next","pause"].includes(action)){e.preventDefault();startInput(code,action);}
  },{capture:true});
  window.addEventListener("keyup",e=>{
    if(sheet.open||prefs.open||mode==="lobby")return;
    if(mode==="play"&&B.owner(settings.bindings,e.code))e.preventDefault();
    endInput(e.code);
  },{capture:true});
  stage.addEventListener("wheel",e=>{
    if(mode!=="play"||sheet.open||prefs.open||!e.deltaY)return;
    e.preventDefault();const code=e.deltaY<0?"WheelUp":"WheelDown",action=B.owner(settings.bindings,code)?.id;
    if(action){startInput(code,action);endInput(code);}
  },{passive:false});
  for(const [id,action] of [["touch-jump","jump"],["touch-fire","fire"],["touch-ping","ping"]]){
    const b=$(id);b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);startInput(id,action);};
    b.onpointerup=e=>{e.preventDefault();endInput(id);};
    if(action==="ping"){
      let last=null;
      b.addEventListener("pointerdown",e=>{last=[e.clientX,e.clientY];});
      b.addEventListener("pointermove",e=>{
        if(!last||!pings?.press)return;
        P.turn(pings,e.clientX-last[0],e.clientY-last[1]);last=[e.clientX,e.clientY];
      });
      b.addEventListener("lostpointercapture",()=>{last=null;});
    }
    b.onpointercancel=()=>{if(mode==="play")pause();};
  }
  const touchMove={KeyW:"forward",KeyA:"left",KeyS:"back",KeyD:"right"};
  document.querySelectorAll("[data-key]").forEach(b=>{
    const source="touch"+b.dataset.key;
    b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);startInput(source,touchMove[b.dataset.key]);};
    b.onpointerup=b.onpointercancel=()=>endInput(source);
  });
  $("start").onclick=startRound;$("preview-start").onclick=startRound;$("game-pause").onclick=pause;
  $("round-main").onclick=()=>{if(mode==="pause")resume();else if(mode==="result"){reroll();startRound();}};
  $("round-alt").onclick=startRound;$("round-leave").onclick=leave;
  $("reroll").onclick=reroll;
  $("shuffle").onclick=()=>{settings.shuffle=!settings.shuffle;mapDeck=[];if(settings.shuffle)reroll();refreshLounge();persist();};
  $("sound").onclick=()=>{settings.sound=!settings.sound;persist();refreshLounge();A.setEnabled(settings.sound);if(settings.sound)wakeSound();};
  $("expand").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();}catch{notice("浏览器限制了全屏，可在独立窗口打开练习场。");}};
  $("resolution").onchange=e=>{settings.resolution=e.target.value;syncSettings();persist();resize();};
  $("fit").onchange=e=>{settings.fit=e.target.value;persist();resize();};
  for(const [id,k,min,max] of [["res-width","width",320,7680],["res-height","height",240,4320]]){
    $(id).onchange=e=>{settings[k]=Math.round(valid(e.target.value||settings[k],min,max,settings[k]));syncSettings();persist();resize();};
  }
  $("fov").oninput=e=>{settings.fov=Number(e.target.value);syncSettings();persist();dirty=true;};
  function setSens(v){settings.sens=Math.round(valid(v,.01,50,settings.sens)*1000)/1000;syncSettings();persist();}
  $("sens").oninput=e=>{
    const n=e.target.valueAsNumber;
    if(Number.isFinite(n)&&n>=.01&&n<=50){settings.sens=n;persist();}
  };
  $("sens").onchange=e=>setSens(e.target.value||settings.sens);
  $("sens-minus").onclick=()=>setSens(settings.sens-.1);$("sens-plus").onclick=()=>setSens(settings.sens+.1);
  const sheet=$("sheet"),prefs=$("preferences");
  function openPreferences(){
    syncSettings();
    if(document.fullscreenElement===stage)stage.append(prefs);
    if(!prefs.open)prefs.showModal();
  }
  $("settings-open").onclick=$("round-settings").onclick=openPreferences;
  $("settings-close").onclick=()=>prefs.close();
  prefs.addEventListener("close",()=>{if(prefs.parentElement===stage)document.body.append(prefs);});
  $("target-highlight").onchange=e=>{settings.highlight=e.target.checked;persist();if(mode==="pause")renderGame();};
  $("library-toggle").onclick=e=>{
    const b=e.currentTarget,expanded=b.getAttribute("aria-expanded")!=="true";
    b.setAttribute("aria-expanded",String(expanded));if(expanded)refreshLibrary();
  };
  $("region-choice").onchange=e=>{
    const id=scene.id;createScene(id,nextVariant(id,e.target.value));persist();
  };
  function showAtlas(body){
    const routes=SkyCourses.routes[scene.id],atlas=SkyAtlas.maps[scene.region||scene.id],view=document.createElement("div");
    const ap=SkyAtlas.project(scene.region||scene.id,...scene.gameSpawn).crop.map(v=>v*100);
    const bp=SkyAtlas.project(scene.region||scene.id,...scene.gameTarget).crop.map(v=>v*100);
    const span=41,x=clamp((ap[0]+bp[0])/2-span/2,0,100-span),y=clamp((ap[1]+bp[1])/2-span/2,0,100-span);
    const mid=SkyAtlas.project(scene.region||scene.id,...scene.gameSpawn).overview;
    const distance=Math.hypot(scene.target[0]-scene.spawn[0],scene.target[2]-scene.spawn[2]);
    const marker=(pt,l,c)=>'<g transform="translate('+pt.join(" ")+')"><circle r="1.34" fill="'+c+'" stroke="#111820" stroke-width=".28"/><text y=".53" fill="#071217" text-anchor="middle" font-size="1.52" font-weight="900">'+l+'</text></g>';
    view.className="atlas-view";
    view.innerHTML='<svg preserveAspectRatio="xMidYMid slice" role="img" aria-label="点位局部图，A 是站位，B 是掩体后的敌人" viewBox="'+[x,y,span,span].join(" ")+'"><image href="'+atlas.crop+'" width="100" height="100"/><line x1="'+ap[0]+'" y1="'+ap[1]+'" x2="'+bp[0]+'" y2="'+bp[1]+'" stroke="#131b23" stroke-width=".65"/><line x1="'+ap[0]+'" y1="'+ap[1]+'" x2="'+bp[0]+'" y2="'+bp[1]+'" stroke="#f6e6bf" stroke-width=".31" stroke-dasharray=".7 .45"/>'+marker(ap,"A","#8fe0d4")+marker(bp,"B","#ffad62")+'</svg><span class="atlas-north">↑ 北</span>';
    const info=document.createElement("div");info.className="atlas-details";
    const inset=document.createElement("div");inset.className="atlas-inset";inset.innerHTML='<img alt="本地图各训练区域中的位置" src="'+atlas.overview+'"><i style="left:'+mid[0]*100+'%;top:'+mid[1]*100+'%"></i>';
    const guide=document.createElement("div");guide.innerHTML='<strong>'+M[scene.id].name+' · '+(scene.poi||M[scene.id].poi)+'</strong><p>'+scene.guide+'</p><div class="atlas-key"><span><b>A</b> 出生点</span><span><b>B</b> 敌人</span><span>水平 '+distance.toFixed(1)+' m</span></div>';
    info.append(inset,guide);body.append(view,info);
    function choose(i,group){
      chooseRoute(i);openSheet("atlas");
      body.querySelector(group+' [aria-pressed="true"]')?.focus({preventScroll:true});
    }
    const regions=document.createElement("div");regions.className="poi-choices";
    regions.setAttribute("role","group");regions.setAttribute("aria-label","选择地标");
    for(const key of SkyCourses.regions(scene.id)){
      const b=document.createElement("button");b.type="button";b.textContent=SkyCourses.poiFor(scene.id,key).poi;
      b.setAttribute("aria-pressed",String(scene.region===key));
      b.onclick=()=>{if(key!==scene.region)choose(nextVariant(scene.id,key),".poi-choices");};
      regions.append(b);
    }
    body.append(regions);
    const choices=document.createElement("div");choices.className="route-choices";
    routes.forEach(([name],i)=>{
      if(SkyCourses.regionOf(scene.id,i)!==scene.region)return;
      const b=document.createElement("button");b.type="button";b.textContent=name;b.setAttribute("aria-pressed",String(i===scene.variant));
      b.onclick=()=>choose(i,".route-choices");
      choices.append(b);
    });
    body.append(choices);
  }
  function openSheet(kind){
    const body=$("sheet-body");body.replaceChildren();const help=kind==="help";$("sheet-title").textContent=help?"操作说明":"训练记录";
    closeBindingEditor?.();closeBindingEditor=null;
    sheet.classList.toggle("controls-sheet",kind==="controls");
    if(kind==="controls"){
      $("sheet-title").textContent="键位与疾跑";
      closeBindingEditor=B.editor(body,settings,()=>{input.clear();syncControls();persist();if(mode==="pause")$("round-alt").textContent="重试原点位  ["+firstKey("retry")+"]";});
    }else if(kind==="atlas"){$("sheet-title").textContent="点位对照 · "+SkyCourses.routes[scene.id].length+" 个";showAtlas(body);}else if(help){
      const list=document.createElement("div");list.className="key-list";
      for(const [id,[action]] of Object.entries(B.actions)){
        const row=document.createElement("div"),label=document.createElement("span"),kbd=document.createElement("kbd");label.textContent=action;kbd.textContent=keyLabel(id);row.append(label,kbd);list.append(row);
      }
      body.append(list);
      const txt=document.createElement("p");txt.className="notes";txt.textContent="按住投掷键查看红色预测线，松开投掷。青白线显示实际飞行和滚动。训练设置里的「墙后目标高亮」控制假人轮廓和头顶血条。短按标点键标记准星位置，双击标敌，长按打开轮盘。";body.append(txt);
      const physics=document.createElement("p");physics.className="notes";
      physics.textContent="S31 普通破片雷静止出手约 "+d.launchSpeed.toFixed(2)+" 米/秒。伤害在爆炸时结算。无遮挡时，距爆心约 "+d.fullRadius.toFixed(2)+" 米以内爆炸伤害为 "+d.fullDamage+"，爆炸半径约 "+d.maxRadius.toFixed(2)+" 米。静止地面上，朝前移动的水平速度沿准星方向加到雷上。原地跳投改变出手高度，起跳速度不会直接叠加到雷上。反弹、滚动和掩体边缘使用训练场的碰撞模型。";
      body.append(physics);
      const details=document.createElement("p");details.className="notes";details.textContent="当前鼠标模式为"+inputMode+"。可在「键位与疾跑」中更改键盘、鼠标和滚轮绑定。使用游戏里的腰射灵敏度和相同鼠标 DPI。扩展视野 120 对应 cl_fovScale 1.70。预设分辨率在训练中生效，支持黑边和拉伸。点位来自本机 S31 地图。使用原版投掷动作和音频，手套选用班加罗尔基础外观。光照、材质反弹和声音混音由浏览器计算。";body.append(details);
      const src=document.createElement("p");src.className="notes";src.innerHTML='<a href="https://apex.source.gs/weapons/frag-grenade/" target="_blank" rel="noopener">本赛季破片雷数据</a>　<a href="https://www.ea.com/games/apex-legends/apex-legends/news/cipher-patch-notes" target="_blank" rel="noopener">EA 地图轮换</a>';body.append(src);
    }else{
      SkyHistory.render(body,practice,scene.id+":"+scene.variant,M,rangeText);
      const list=document.createElement("div");list.className="log-list";
      for(const r of roundRecords()){
        if(!r)continue;
        const spec=M[r.id];if(!spec||!Number.isFinite(r.distance)||!Number.isFinite(r.damage))continue;
        const row=document.createElement("div"),name=document.createElement("strong"),distance=document.createElement("span"),damage=document.createElement("b");row.className="log-row";
        name.textContent=[spec.name,r.poi||spec.poi,r.place||spec.places[r.variant]].filter(Boolean).join(" · ");
        distance.textContent=r.maxDamage===200&&Number.isFinite(r.time)?r.hits+" / "+r.shots+" 投命中 · "+r.time.toFixed(1)+" s":r.distance.toFixed(1)+" m";
        damage.textContent=r.damage+" / "+(r.maxDamage||100);row.append(name,distance,damage);list.append(row);
      }
      if(list.childElementCount){
        const archive=document.createElement("details"),title=document.createElement("summary");
        archive.className="round-history";title.textContent="击倒回合摘要（"+list.childElementCount+"）";
        archive.append(title,list);body.append(archive);
      }
    }
    if(!sheet.open){
      if(document.fullscreenElement===stage)stage.append(sheet);
      sheet.showModal();
    }
  }
  sheet.addEventListener("close",()=>{closeBindingEditor?.();closeBindingEditor=null;if(sheet.parentElement===stage)document.body.append(sheet);});
  $("controls-open").onclick=$("round-controls").onclick=()=>openSheet("controls");
  $("atlas-open").onclick=()=>{if(mode==="lobby")openSheet("atlas");};
  $("open-help").onclick=()=>openSheet("help");$("nav-log").onclick=()=>openSheet("log");$("nav-range").onclick=()=>{if(sheet.open)sheet.close();$("start").focus();};
  $("sheet-close").onclick=()=>sheet.close();sheet.addEventListener("click",e=>{if(e.target===sheet){const a=sheet.getBoundingClientRect();if(e.clientX<a.left||e.clientX>a.right||e.clientY<a.top||e.clientY>a.bottom)sheet.close();}});
  new ResizeObserver(()=>{resize();if(mode!=="lobby"&&game)renderGame();}).observe(stage);
  window.addEventListener("resize",resize);
  makeCards();syncSettings();syncControls();createScene(settings.map,nextVariant(settings.map));resize();renderLounge();
  $("start").disabled=false;requestAnimationFrame(loop);
})();
