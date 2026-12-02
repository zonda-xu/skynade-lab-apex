"use strict";
(() => {
  const rad = Math.PI / 180;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const data = Object.freeze({
    fuse: 3.5, draw: 0.60, prime: 0.25, release: 0.7*7/23, drawReady: 0.6*9/16, shotInterval: 1/.83,
    rollRetention: .05, bounceShallow: .6, bounceSteep: .4, bounceNormal: .3, bounceScatter: .05, rollSpeed: 200*.0254, grazeFractionSquared: .01,
    launchSpeed: 1300 * 0.0254, ownerVelocityScale: 1, baseVelocityScale: 1, launchPitchOffset: 9 * rad, gravity: 750 * 0.0254, radius: 3.45660 * .0254,
    fullRadius: 125 * 0.0254, maxRadius: 350 * 0.0254, fullDamage: 100,
    walk: 173.5 * 0.0254, sprint: 260 * 0.0254, crouch: 80 * 0.0254,
    eye: 60*.0254, crouchEye: 32*.0254, radiusPlayer: 16*.0254,
    standHeight: 72*.0254, crouchHeight: 47*.0254, stepHeight: 22*.0254,
    playerGravity: 750*.0254, jumpHeight: 56*.0254, recoveredJumpApex: 55.27*.0254, practiceHalfWidth: 5,
    airAccel: 500*.0254, airCap: 60*.0254, groundBrake: 1250*.0254,
    sensitivityYaw: 0.022, step: 1 / 120
  });
  const maps = {
    moon: {name:"残月", en:"BROKEN MOON", poi:"地形改造器", places:["货运坪双箱","外环防爆墙","检修平台"], enPoi:"TERRAFORMER", palette:["#37374e","#c4a5aa","#91a0c6","#7b7882"], distances:[29,40,48]},
    storm: {name:"风暴点", en:"STORM POINT", poi:"气压计", places:["岸边货箱","涡轮旁挡板","装卸站平台"], enPoi:"BAROMETER", palette:["#3c86a1","#eddbc3","#93abb2","#93896f"], distances:[32,43,26]},
    district: {name:"电力区", en:"E-DISTRICT", poi:"霓虹广场", places:["街口货箱","广场隔墙","商铺前平台"], enPoi:"NEON SQUARE", palette:["#526e9b","#e5c4bf","#9cabc6","#686c78"], distances:[27,37,46]}
  };
  function rng(seed) {
    let x = seed >>> 0 || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  }
  function box(x, y, z, w, h, d, material = "metal") {
    return {x,y,z,w,h,d,material, min:[x-w/2,y-h/2,z-d/2], max:[x+w/2,y+h/2,z+d/2]};
  }
  function scenario(id, variant, seed) {
    if (globalThis.SkyCourses?.available(id)) return SkyCourses.make(id,variant,seed);
    const rand = rng(seed), spec = maps[id];
    const spawn = [(rand() - 0.5) * 3.6, 0, (rand() - 0.5) * 2];
    const x = (rand() - 0.5) * 5.4;
    const z = -spec.distances[variant] + (rand() - 0.5) * 4.8;
    const side = rand() > 0.5 ? 1 : -1;
    const floor = variant === 2 ? 1.50 : 0;
    const pieces = [];
    if (floor) pieces.push({kind:"deck",b:box(x,floor/2,z-1.3,12,floor,9.4)});
    if (variant === 0) {
      pieces.push({kind:"crate",b:box(x,1.35,z,3.35,2.7,2.55)});
      pieces.push({kind:"crate",b:box(x+3.0*side,0.87,z-0.55,2.4,1.74,2.25)});
    } else if (variant === 1) {
      pieces.push({kind:"wall",b:box(x,1.65,z,7.4,3.3,1.28,"stone")});
      pieces.push({kind:"crate",b:box(x-4.8*side,1.1,z+1.1,2.0,2.2,2.5)});
    } else {
      pieces.push({kind:"wall",b:box(x,floor+1.22,z+0.75,5.4,2.44,1.35,"stone")});
      pieces.push({kind:"crate",b:box(x+4.0*side,floor+1.2,z-0.1,2.4,2.4,2.5)});
    }
    const target = [x + (rand()-0.5)*1.65, floor, z-2.1-rand()*0.75];
    const yaw = Math.atan2(x-spawn[0],spawn[2]-z);
    return {id,variant,seed:seed>>>0,spawn,target,pieces,yaw,boxes:pieces.map(p=>p.b)};
  }
  function verticalFov(slider) {
    const scale=slider<=110?1+(slider-70)*.01375:1.55+(slider-110)*.015;
    const horizontal43=Math.round(70*scale)*rad;
    return 2 * Math.atan(Math.tan(horizontal43 / 2) * 0.75);
  }
  function launch(eye,yaw,pitch,vx=0,vz=0,seed=1,baseVelocity=null) {
    const launchAngle=pitch+data.launchPitchOffset*clamp(1-pitch/(Math.PI/2),0,1);
    const sy=Math.sin(yaw),cy=Math.cos(yaw);
    // S31 projects the owner's horizontal velocity onto the horizontal view direction,
    // clamps negative motion to zero, then adds it along the unadjusted 3D view.
    const forwardSpeed=Math.max(0,vx*sy-vz*cy)*data.ownerVelocityScale;
    const horizontal=data.launchSpeed*Math.cos(launchAngle)+forwardSpeed*Math.cos(pitch);
    const v=[sy*horizontal,data.launchSpeed*Math.sin(launchAngle)+forwardSpeed*Math.sin(pitch),-cy*horizontal];
    // Base velocity imparted by the environment is a separate three-axis term.
    if(baseVelocity)for(let i=0;i<3;i++)v[i]+=baseVelocity[i]*data.baseVelocityScale;
    return {p:eye.slice(),launchYaw:yaw,launchPitch:pitch,v,age:0,resting:false,support:null,bounces:0,touchedDummy:false,done:false,random:rng(seed),
      spin:[10*rad,-1600*rad,-10*rad],orientation:[0,0,0,1]};
  }
  function launchFromPose(pose,seed){
    return launch(pose.eye,pose.yaw,pose.pitch,pose.vx,pose.vz,seed,pose.baseVelocity);
  }
  function throwOffset(origin,target,burst){
    const dx=target[0]-origin[0],dz=target[2]-origin[2],range=Math.hypot(dx,dz);
    if(range<.01)return null;
    const x=burst[0]-target[0],z=burst[2]-target[2];
    return {depth:(x*dx+z*dz)/range,side:(-x*dz+z*dx)/range,height:burst[1]-target[1]-.85};
  }
  // Earliest intersection with a swept sphere's expanded box. Outward contacts
  // are skipped so a projectile can immediately leave the surface it just hit.
  function segmentBox(a,d,b,r=0) {
    let enter=-Infinity, leave=Infinity, axis=-1, sign=0;
    for (let i=0;i<3;i++) {
      const lo=b.min[i]-r, hi=b.max[i]+r;
      if (Math.abs(d[i])<1e-9) {if(a[i]<lo || a[i]>hi) return null;continue;}
      const t0=(lo-a[i])/d[i], t1=(hi-a[i])/d[i];
      const near=Math.min(t0,t1);
      if (near>enter) {enter=near;axis=i;sign=d[i]>0?-1:1;}
      leave=Math.min(leave,Math.max(t0,t1));
      if (enter>leave) return null;
    }
    if (enter < -1e-7 || enter>1 || leave<0 || axis<0) return null;
    return {t:Math.max(0,enter),axis,sign,material:b.material};
  }
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  function grenadeTrace(p,delta,boxes,dummy,surface){
    const r=data.radius;
    let hit=surface?.trace(p,delta,r,"grenade")||null;
    if(!surface&&delta[1]<0&&p[1]+delta[1]<=r){
      hit={t:clamp((r-p[1])/delta[1],0,1),normal:[0,1,0],material:"ground"};
    }
    function check(box){
      const h=segmentBox(p,delta,box,r);
      if(h&&(!hit||h.t<hit.t)){
        const normal=[0,0,0];normal[h.axis]=h.sign;
        hit={t:h.t,normal,material:box===dummy?"dummy":box.material};
      }
    }
    for(const box of boxes)check(box);
    if(dummy)check(dummy);
    return hit;
  }
  function rotateGrenade(g,dt){
    const [x,y,z]=g.spin,length=Math.hypot(x,y,z);
    if(length<1e-5||dt<=0)return;
    const a=length*dt*.5,h=Math.sin(a)/length,w=Math.cos(a);
    const [qx,qy,qz,qw]=g.orientation;
    g.orientation=[w*qx+h*(x*qw+y*qz-z*qy),w*qy+h*(y*qw+z*qx-x*qz),
      w*qz+h*(z*qw+x*qy-y*qx),w*qw-h*(x*qx+y*qy+z*qz)];
  }
  function rollStep(g,dt){
    const n=g.support,lambda=-Math.log(data.rollRetention),keep=Math.exp(-lambda*dt),time=(1-keep)/lambda;
    const gravity=[0,-data.gravity,0],inward=dot(gravity,n),along=dot(g.v,n);
    const v=g.v.map((x,i)=>x-along*n[i]),a=gravity.map((x,i)=>x-inward*n[i]);
    return {delta:v.map((x,i)=>x*time+a[i]*(dt-time)/lambda),velocity:v.map((x,i)=>x*keep+a[i]*time)};
  }
  function trackGround(g,boxes,surface){
    // Follow the collision hull instead of sticking to a stale ramp plane.
    // When support ends at a ledge the next substep is ordinary free flight.
    const p=g.p,previous=g.support,up=.025,drop=.075;
    const h=grenadeTrace(p.map((v,i)=>v+up*previous[i]),previous.map(v=>-drop*v),boxes,null,surface);
    if(!h||h.normal[1]<=0){g.support=null;return;}
    for(let i=0;i<3;i++)p[i]+=previous[i]*(up-drop*h.t+.0006);
    const n=g.support=h.normal,vn=dot(g.v,n);g.v=g.v.map((v,i)=>v-vn*n[i]);
    g.spin=cross(n,g.v).map(v=>v/data.radius);
    if(n[1]>.999&&Math.hypot(...g.v)<.055){g.v=[0,0,0];g.spin=[0,0,0];g.resting=true;}
  }
  function scatterBounce(g,n,w){
    const speed=Math.hypot(...w);
    if(speed<1e-8)return w;
    const q=w.map(v=>v/speed),cosine=dot(q,n);
    let lateral,lift;
    if(cosine<.95){
      lateral=cross(n,q);const length=Math.hypot(...lateral);
      if(length<1e-8)return w;
      lateral=lateral.map(v=>v/length);lift=cross(q,lateral);
    }else{
      const horizontal=Math.hypot(q[0],q[2]);
      if(Math.abs(w[0])<1e-6*.0254&&Math.abs(w[2])<1e-6*.0254){
        lateral=[0,0,1];lift=[-w[1]/.0254,0,0];
      }else{
        lateral=[-q[2]/horizontal,0,q[0]/horizontal];lift=cross(lateral,q);
      }
    }
    // The game's random angle interval has reversed endpoints.
    const phi=6.28318024+(1-6.28318024)*g.random();
    const radius=speed*data.bounceScatter*g.random(),extra=speed*data.bounceScatter*g.random()**6;
    const across=radius*Math.cos(phi),up=radius*cosine*Math.sin(phi);
    const outgoing=w.map((v,i)=>v+across*lateral[i]+up*lift[i]+extra*n[i]);
    const vertical=Math.abs(outgoing[1]);
    if(Math.abs(outgoing[0])+Math.abs(outgoing[2])<.01*vertical){
      outgoing[0]+=(g.random()*2-1)*.2*vertical;
      outgoing[2]-=(g.random()*2-1)*.2*vertical;
    }
    return outgoing;
  }
  function resolveContact(g,hit,age,dt,onContact){
    const n=hit.normal,v=g.v,inward=Math.max(0,-dot(v,n)),speed=Math.hypot(...v);
    const rolling=n[1]>0&&(speed<data.rollSpeed||inward*inward<data.grazeFractionSquared*speed*speed);
    const direct=hit.material==="dummy"&&!g.touchedDummy;
    if(direct)g.touchedDummy=true;
    const contact={p:g.p.slice(),normal:n,material:hit.material,strength:inward,age,direct,rolling};
    g.contact=contact;if(!rolling)g.bounces++;if(onContact)onContact(contact);
    for(let k=0;k<3;k++)g.p[k]+=n[k]*.0006;
    const retain=rolling?Math.pow(data.rollRetention,dt):
      data.bounceShallow+(data.bounceSteep-data.bounceShallow)*clamp(inward/(speed||1),0,1);
    const outgoing=v.map((u,k)=>retain*(u+inward*n[k]+data.bounceNormal*inward*n[k]));
    g.v=scatterBounce(g,n,outgoing);
    const normalSpeed=dot(g.v,n);
    // Keep visible separation from the ground until the hop fits inside the collision skin.
    g.support=null;
    if(rolling){
      if(normalSpeed*normalSpeed<=2*data.gravity*n[1]*.00065){
        g.support=n;g.v=g.v.map((u,k)=>u-normalSpeed*n[k]);
      }
      g.spin=cross(n,g.v).map(u=>u/data.radius);
    }else g.spin=g.spin.map(u=>u*retain);
  }
  function stepGrenade(g,dt,boxes,dummy=null,surface=null,onContact=null) {
    if(g.done)return;
    g.contact=null;
    const used=Math.min(dt,Math.max(0,data.fuse-g.age));
    let left=used;
    for(let pass=0;pass<8&&left>1e-7&&!g.resting;pass++){
      const rolling=!!g.support,roll=rolling?rollStep(g,left):null,v=g.v;
      const delta=roll?roll.delta:[v[0]*left,v[1]*left-.5*data.gravity*left*left,v[2]*left];
      let hit=grenadeTrace(g.p,delta,boxes,dummy,surface);
      // Adjacent coplanar floor triangles can share an edge at contact. Sweep
      // obstacles with the same hull, but let support following handle seams.
      if(rolling&&hit&&hit.normal[1]>.5&&dot(hit.normal,g.support)>.985&&Math.abs(dot(delta,hit.normal))<.0007)hit=null;
      const fraction=hit?hit.t:1,time=left*fraction;
      for(let k=0;k<3;k++)g.p[k]+=delta[k]*fraction;
      if(rolling){
        g.v=hit?rollStep(g,time).velocity:roll.velocity;
        g.spin=cross(g.support,g.v).map(n=>n/data.radius);
      }else g.v[1]-=data.gravity*time;
      rotateGrenade(g,time);
      if(!hit){if(rolling)trackGround(g,boxes,surface);break;}
      resolveContact(g,hit,g.age+used-left+time,dt,onContact);
      left-=time;
    }
    g.age+=used;
    if(g.age>=data.fuse-1e-9){g.age=data.fuse;g.done=true;}
  }
  function blocked(a,b,boxes,surface=null) {
    const d=b.map((n,i)=>n-a[i]);
    const world=surface?.trace(a,d,0,"los");
    if(world && world.t>.00005 && world.t<.9999) return true;
    return boxes.some(o=>{
      if(a.every((v,i)=>v>o.min[i]+0.002 && v<o.max[i]-0.002)) return true;
      const c=segmentBox(a,d,o);
      return c && c.t>0.0001 && c.t<0.9999;
    });
  }
  function result(g,s) {
    const center=s.target.map((v,i)=>v+(i===1?0.85:0));
    const distance=Math.hypot(...center.map((v,i)=>v-g.p[i]));
    // Sample the body at three heights so a low lip can shelter feet and leave the torso visible.
    const shielded=[0.35,0.91,1.52].every(h=>blocked(g.p,[center[0],s.target[1]+h,center[2]],s.boxes,s.surface));
    const blast=shielded?0:Math.round(data.fullDamage*clamp((data.maxRadius-distance)/(data.maxRadius-data.fullRadius),0,1));
    return {distance,damage:blast,shielded,blast,bounces:g.bounces};
  }
  function player(s) {
    return {x:s.spawn[0],y:s.spawn[1],z:s.spawn[2],vx:0,vy:0,vz:0,eye:data.eye,duck:0,
      height:data.standHeight,sprintBlend:0,onGround:true,sinceGround:0,sinceLanding:1,
      sinceSlide:3,sliding:false,duckPressed:false,fromJump:false,stride:0,
      groundMaterial:"concrete",directionMask:0,cue:null,
      walkFloor:s.spawn[1],safePosition:s.spawn.slice()};
  }
  function floorAt(s,x,z,top,bottom) {
    let floor=s.surface?s.surface.floor(x,z,top,bottom):top>=0 && bottom<=0?{y:0,material:"ground"}:null;
    for(const b of s.boxes){
      const y=b.max[1];if(x<b.min[0]||x>b.max[0]||z<b.min[2]||z>b.max[2]||y>top||y<bottom)continue;
      if(!floor||y>floor.y)floor={y,material:b.material};
    }
    return floor;
  }
  // Follow the practice platform independently of the player's height during a jump.
  // Equal limits in both directions keep steps and slopes traversable on the return.
  function stepFloor(s,x,z,height,top=Infinity){
    const reach=data.stepHeight+.03;
    return floorAt(s,x,z,Math.min(top,height+reach),height-reach);
  }
  function ceilingAt(s,x,z,low,high){
    if(high<=low)return Infinity;
    const h=s.surface?.trace([x,low,z],[0,high-low,0],0,"player");
    let y=h?low+(high-low)*h.t:Infinity;
    for(const b of s.boxes)if(x>b.min[0]&&x<b.max[0]&&z>b.min[2]&&z<b.max[2]&&b.min[1]>low&&b.min[1]<high)y=Math.min(y,b.min[1]);
    return y;
  }
  function groundVelocity(p,dirX,dirZ,speed,dt,crouched){
    const braking=(crouched?1500*.0254:data.groundBrake)*dt;
    // Keep the existing component in the requested direction. This gives a
    // measured stopping distance when releasing, reversing or strafing.
    const along=Math.max(0,p.vx*dirX+p.vz*dirZ);
    let sideX=p.vx-dirX*along,sideZ=p.vz-dirZ*along;
    const side=Math.hypot(sideX,sideZ);
    if(side){const keep=Math.max(0,1-braking/side);sideX*=keep;sideZ*=keep;}
    let forward=along;
    if(along>speed){forward=Math.max(speed,along-braking);}
    else{
      let remaining=dt;
      for(const [limit,rate] of [[120*.0254,2500*.0254],[data.walk,450*.0254],[speed,100*.0254]]){
        const delta=Math.min(speed,limit)-forward;
        if(delta<=0)continue;
        const added=Math.min(delta,rate*remaining);forward+=added;remaining-=added/rate;
        if(remaining<1e-9)break;
      }
    }
    p.vx=sideX+dirX*forward;p.vz=sideZ+dirZ*forward;
  }
  function move(p,s,keys,yaw,dt,jump=false,stick=null) {
    p.cue=null;p.sinceLanding+=dt;p.sinceSlide+=dt;
    const f=Number(keys.has("KeyW"))-Number(keys.has("KeyS"))-(stick?.y||0);
    const side=Number(keys.has("KeyD"))-Number(keys.has("KeyA"))+(stick?.x||0);
    const directionMask=(keys.has("KeyW")||stick?.y<0?1:0)|(keys.has("KeyA")||stick?.x<0?2:0)|
      (keys.has("KeyS")||stick?.y>0?4:0)|(keys.has("KeyD")||stick?.x>0?8:0);
    const newAirPress=!p.onGround&&!!(directionMask&~p.directionMask);p.directionMask=directionMask;
    const duck=keys.has("ControlLeft")||keys.has("ControlRight")||keys.has("KeyC");
    const shift=keys.has("ShiftLeft")||keys.has("ShiftRight");
    const magnitude=Math.hypot(f,side),length=magnitude||1,cos=Math.cos(yaw),sin=Math.sin(yaw);
    const dirX=(f*sin+side*cos)/length,dirZ=(-f*cos+side*sin)/length;
    const oldSpeed=Math.hypot(p.vx,p.vz);
    if(duck&&!p.duckPressed&&p.onGround&&p.sinceSlide>=2&&oldSpeed>=200*.0254){
      const boost=Math.min(400*.0254,oldSpeed+150*.0254)/oldSpeed;
      p.vx*=boost;p.vz*=boost;p.sliding=true;p.sinceSlide=0;
    }
    p.duckPressed=duck;
    if(!duck||oldSpeed<125*.0254)p.sliding=false;
    let nextDuck=clamp(p.duck+(duck?dt/.38:-dt/.22),0,1);
    let height=data.standHeight+(data.crouchHeight-data.standHeight)*nextDuck;
    if(height>p.height&&ceilingAt(s,p.x,p.z,p.y+p.height-.002,p.y+height+.002)<Infinity){
      nextDuck=p.duck;height=p.height;
    }
    p.duck=nextDuck;p.height=height;
    const run=shift&&f>0&&!duck;
    const strength=Math.min(1,magnitude);
    const speed=(duck?data.crouch:run?data.sprint:data.walk)*strength;
    if(jump&&(p.onGround||(!p.fromJump&&p.sinceGround<.20))){
      const fatigue=.3+.7*clamp((p.sinceLanding-.15)/(.75-.15),0,1);
      if(p.onGround&&p.duck===0&&!p.sliding&&fatigue===1){
        // Use the measured apex even when a weapon event splits the takeoff tick.
        p.vy=Math.sqrt(2*data.playerGravity*data.recoveredJumpApex);
      }else{
        const height=(p.sliding?50*.0254:data.jumpHeight)*fatigue;
        p.vy=(p.onGround?0:p.vy)+Math.sqrt(2*data.playerGravity*height)-.5*data.playerGravity*dt;
      }
      p.onGround=false;p.fromJump=true;p.sliding=false;p.cue="jump";
    }
    if(p.onGround){
      if(p.sliding){const v=Math.hypot(p.vx,p.vz),k=Math.max(0,1-4.0*dt/(v||1));p.vx*=k;p.vz*=k;}
      else groundVelocity(p,dirX,dirZ,speed,dt,duck);
    }else if(newAirPress&&(f||side)&&p.fromJump&&p.sinceGround<.498&&oldSpeed>.05){
      const k=.492*clamp((.498-p.sinceGround)/.220,0,1);
      const x=(1-k)*p.vx/oldSpeed+k*dirX,z=(1-k)*p.vz/oldSpeed+k*dirZ,n=Math.hypot(x,z);
      if(n>1e-6){p.vx=x*oldSpeed/n;p.vz=z*oldSpeed/n;}
    }else if(f||side){
      const room=data.airCap*strength-(p.vx*dirX+p.vz*dirZ);
      const push=clamp(room,0,data.airAccel*dt);p.vx+=dirX*push;p.vz+=dirZ*push;
    }
    const oldX=p.x,oldZ=p.z,stepUp=p.onGround?data.stepHeight:.035;
    const half=data.radiusPlayer;
    for(const [key,v,axis] of [["x","vx",0],["z","vz",2]]){
      const start=p[key],limit=data.practiceHalfWidth;
      const dest=clamp(start+p[v]*dt,s.spawn[axis]-limit,s.spawn[axis]+limit);
      const ds=dest-start;
      if(Math.abs(ds)<1e-9){if(Math.abs(p[v])>1e-7)p[v]=0;continue;}
      const x=key==="x"?dest:p.x,z=key==="z"?dest:p.z;
      const boxHit=s.boxes.some(b=>x>b.min[0]-half&&x<b.max[0]+half&&z>b.min[2]-half&&z<b.max[2]+half&&b.max[1]>p.y+stepUp&&b.min[1]<p.y+p.height-.02);
      let solid=boxHit;
      if(!solid&&s.surface){
        const delta=[axis===0?ds:0,0,axis===2?ds:0];
        for(const offset of [stepUp+half,p.height-half]){
          const hit=s.surface.trace([p.x,p.y+offset,p.z],delta,half,"wall");
          if(hit){solid=true;break;}
        }
      }
      // On a jump, an overlapping surface above our feet is not a landing floor.
      const top=p.y+(p.onGround?data.stepHeight+.03:.003);
      const foothold=solid?null:stepFloor(s,x,z,p.walkFloor,top);
      if(!foothold){p[v]=0;continue;}
      p.walkFloor=foothold.y;
      p[key]=dest;if(Math.abs(ds-p[v]*dt)>.00001)p[v]=0;
    }
    if(p.onGround){
      const support=stepFloor(s,p.x,p.z,p.y);
      if(support){p.y=support.y;p.groundMaterial=support.material;p.sinceGround=0;}
      else{p.onGround=false;p.fromJump=false;p.sinceGround=0;}
    }
    if(!p.onGround){
      p.sinceGround+=dt;
      const newY=p.y+p.vy*dt-.5*data.playerGravity*dt*dt;
      if(newY>p.y){
        const ceiling=ceilingAt(s,p.x,p.z,p.y+p.height,p.height+newY+.001);
        if(Number.isFinite(ceiling)){p.y=ceiling-p.height-.002;p.vy=0;}else{p.y=newY;p.vy-=data.playerGravity*dt;}
      }else{
        const support=floorAt(s,p.x,p.z,p.y+.003,newY-.006);
        if(support){
          p.y=support.y;p.vy=0;p.onGround=true;p.groundMaterial=support.material;p.sinceGround=0;
          if(p.fromJump)p.sinceLanding=0;
          p.fromJump=false;p.stride=0;p.cue="land";
        }else{p.y=newY;p.vy-=data.playerGravity*dt;}
      }
    }
    // A missed collision seam must never leave the player below the practice floor.
    if(p.y<p.walkFloor-data.stepHeight-.03){
      [p.x,p.y,p.z]=p.safePosition;
      p.walkFloor=p.y;p.vx=0;p.vy=0;p.vz=0;p.onGround=true;p.fromJump=false;
      p.sinceGround=0;p.sinceLanding=1;p.sliding=false;p.stride=0;p.cue=null;
    }else if(p.onGround){
      if(Math.abs(p.y-p.walkFloor)<.04){
        p.safePosition[0]=p.x;p.safePosition[1]=p.y;p.safePosition[2]=p.z;
      }
      p.stride+=Math.hypot(p.x-oldX,p.z-oldZ);
      if(p.stride>(duck?1.36:run?2.12:1.76)){p.stride=0;if(!p.cue)p.cue="step";}
    }
    p.sprintBlend=clamp(p.sprintBlend+(run&&p.onGround?dt/.2:-dt/.15),0,1);
    const posture=nextDuck*nextDuck*(3-2*nextDuck);
    p.eye=data.eye+(data.crouchEye-data.eye)*posture-.0254*6*Math.sin(p.sprintBlend*Math.PI/2);
  }
  globalThis.SkySim={data,maps,clamp,rad,rng,box,scenario,verticalFov,launch,launchFromPose,throwOffset,stepGrenade,result,blocked,segmentBox,player,move,floorAt,stepFloor};
})();
