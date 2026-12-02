"use strict";
(() => {
  const S=SkySim,d=S.data,trailLife=2,epsilon=1e-9;
  function create(seed){
    return {seed:seed>>>0,time:0,action:"draw",actionClock:0,throwPitch:null,releaseDuration:d.release,
      down:false,throwRequested:false,nextToss:0,projectiles:[],shots:0,hitShots:0,
      target:{shield:100,health:100},lastFeedback:null,lastToss:null,lastBlast:-Infinity,result:null};
  }
  function canPress(r){
    if(r.result||r.down)return false;
    return r.action==="ready"||r.action==="draw"&&r.actionClock+epsilon>=d.drawReady;
  }
  function press(r){
    if(!canPress(r))return false;
    r.down=true;r.throwRequested=false;r.action="aim";r.actionClock=0;
    return true;
  }
  function release(r){
    if(!r.down)return;
    r.down=false;
    if(r.action==="aim")r.throwRequested=true;
  }
  function cancelInput(r){
    // Pausing cancels a held aim. A released throw is already committed and
    // keeps its remaining animation time until the round resumes.
    if(r.down&&r.action==="aim"){r.action="ready";r.actionClock=0;r.throwRequested=false;}
    r.down=false;
  }
  function applyDamage(target,amount){
    const shieldDamage=Math.min(target.shield,Math.max(0,amount));
    const healthDamage=Math.min(target.health,Math.max(0,amount-shieldDamage));
    const shieldBroken=shieldDamage>0&&shieldDamage===target.shield;
    target.shield-=shieldDamage;target.health-=healthDamage;
    return {shieldDamage,healthDamage,shieldBroken,killed:healthDamage>0&&target.health===0};
  }
  const shotSeed=r=>(r.seed^Math.imul(r.shots+1,0x9e3779b1))>>>0;
  function keepPoint(g,p){
    const last=g.path[g.path.length-1];
    if(!last||Math.hypot(p[0]-last[0],p[1]-last[1],p[2]-last[2])>.002)g.path.push(p.slice());
  }
  function weaponDeadline(r,now,pose){
    switch(r.action){
      case "draw":return d.draw;
      case "ready":return Infinity;
      case "aim":{
        if(!r.throwRequested)return Infinity;
        // A fresh press can prime the next grenade at the draw-ready event. Fire
        // rate limits consecutive projectile releases while the pin is pulled.
        if(r.nextToss<=now)return d.prime;
        const pitch=(typeof pose==="function"?pose():pose).pitch;
        const release=SkyViewmodel.rig.releaseDelay(pitch);
        return Math.max(d.prime,r.nextToss-(now-r.actionClock)-release);
      }
      case "release":return r.releaseDuration;
      case "launched":return (r.throwPitch>S.rad ? .70 : .40)-r.releaseDuration;
      default:return Infinity;
    }
  }
  function changeWeapon(r,pose,now,events){
    switch(r.action){
      case "draw":
        r.action="ready";
        break;
      case "aim":
        r.action="release";r.throwPitch=pose.pitch;r.releaseDuration=SkyViewmodel.rig.releaseDelay(r.throwPitch);r.throwRequested=false;
        break;
      case "release":{
        const g=S.launchFromPose(pose,shotSeed(r));
        r.nextToss=now+d.shotInterval;
        g.id=++r.shots;g.born=now;g.throwPitch=r.throwPitch;g.path=[g.p.slice()];g.nextSample=1/40;
        g.explodedAt=null;
        r.projectiles.push(g);r.action="launched";
        events.push({type:"throw",time:now,grenade:g});break;
      }
      case "launched":
        r.action="draw";r.throwPitch=null;events.push({type:"draw",time:now});break;
    }
    r.actionClock=0;
  }
  function registerHit(r,g,amount,at,distance,events){
    if(r.result||amount<=0)return;
    const hit=applyDamage(r.target,amount);
    r.hitShots++;
    r.lastFeedback={type:"hit",time:at,shot:g.id,...hit};
    events.push({type:"targetHit",time:at,...hit});
    if(hit.killed){
      r.result={time:at,shots:r.shots,hitShots:r.hitShots,damage:200,distance,shot:g.id};
      cancelInput(r);events.push({type:"kill",time:at,result:r.result});
    }
    return hit;
  }
  function advanceProjectiles(r,dt,scene,events){
    const contacts=[];
    for(const g of r.projectiles){
      if(g.done)continue;
      S.stepGrenade(g,dt,scene.boxes,r.result?null:scene.dummy,scene.surface,hit=>{
        keepPoint(g,hit.p);
        if(!hit.rolling&&hit.strength>.75||hit.direct)contacts.push({type:"bounce",time:g.born+hit.age,grenade:g,hit});
      });
      if(g.age+epsilon>=g.nextSample||g.done||g.resting){
        keepPoint(g,g.p);g.nextSample=(Math.floor((g.age+epsilon)*40)+1)/40;
      }
      if(g.done){
        g.explodedAt=g.born+d.fuse;
        contacts.push({type:"blast",time:g.explodedAt,grenade:g});
      }
    }
    contacts.sort((a,b)=>a.time-b.time||a.grenade.id-b.grenade.id);
    for(const event of contacts){
      const g=event.grenade;events.push(event);
      if(event.type!=="blast")continue;
      r.lastBlast=event.time;
      if(r.result)continue;
      const explosion=S.result(g,scene);
      r.lastToss={shot:g.id,time:event.time,offset:S.throwOffset(g.path[0],scene.target,g.p),covered:explosion.shielded&&explosion.distance<=d.maxRadius};
      const hit=explosion.blast?registerHit(r,g,explosion.blast,event.time,explosion.distance,events):null;
      event.outcome={damage:hit?hit.shieldDamage+hit.healthDamage:0,offset:r.lastToss.offset,
        covered:r.lastToss.covered,distance:explosion.distance};
      if(!hit&&(r.lastFeedback?.type!=="hit"||event.time-r.lastFeedback.time>.15)){
        r.lastFeedback={type:explosion.shielded&&explosion.distance<=d.maxRadius?"covered":"miss",time:event.time,shot:g.id};
      }
    }
  }
  function step(r,dt,scene,pose,moveActor){
    const end=r.time+dt,events=[];let now=r.time;
    while(now<end-epsilon){
      const deadline=r.result?Infinity:weaponDeadline(r,now,pose);
      const take=Math.min(end-now,Math.max(0,deadline-r.actionClock));
      if(take>0){
        moveActor?.(take);advanceProjectiles(r,take,scene,events);r.actionClock+=take;now+=take;
      }
      if(r.result||r.actionClock+epsilon<deadline){
        if(now<end-epsilon){moveActor?.(end-now);advanceProjectiles(r,end-now,scene,events);r.actionClock+=end-now;}
        break;
      }
      // Release can fall between two fixed ticks. Read the pose at that instant,
      // after the player has advanced only as far as this weapon event.
      changeWeapon(r,typeof pose==="function"?pose():pose,now,events);
    }
    r.time=end;
    while(r.projectiles.length&&r.projectiles[0].explodedAt!==null&&end+epsilon>=r.projectiles[0].explodedAt+trailLife)r.projectiles.shift();
    return events;
  }
  function trailOpacity(grenade,now){
    return grenade.explodedAt==null?1:S.clamp((grenade.explodedAt+trailLife-now)/.45,0,1);
  }
  globalThis.SkyRound={create,canPress,press,release,cancelInput,applyDamage,step,shotSeed,trailLife,trailOpacity};
})();
