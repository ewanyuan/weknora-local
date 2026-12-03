import Phaser from 'phaser'
import { PLACES, WORLD, SPAWN, PLOT_POINTS, isLand, walkPath } from './town-model'
import { cropInfo, cropStage, type FarmState } from './farm-model'
import { FocusFarmScene } from './FocusFarmScene'

type Hooks={open:(id:string)=>void;ready:()=>void;position:(x:number,y:number)=>void;failure:(message:string)=>void}
const font='"Microsoft YaHei", "PingFang SC", sans-serif'
export class TownScene extends Phaser.Scene {
  private hooks:Hooks; private player!:Phaser.GameObjects.Sprite; private shadow!:Phaser.GameObjects.Ellipse
  private pressed=new Set<string>(); private route:{x:number;y:number}[]=[]; private pendingPlace=''
  private labels=new Map<string,Phaser.GameObjects.Text>(); private ring!:Phaser.GameObjects.Graphics
  private dutyBoard?:Phaser.GameObjects.Text
  private links!:Phaser.GameObjects.Graphics; private garden!:Phaser.GameObjects.Graphics
  private crops:Phaser.GameObjects.GameObject[]=[]; private farmSignature=''
  private growthObjects:Phaser.GameObjects.GameObject[]=[];private growthSignature=''
  private selected='library'; private blocked=false; private quiet=true; private reduced=false; private lastPosition=0
  private audio?:AudioContext; private idleTweens:Phaser.Tweens.Tween[]=[]; private facing='south'
  constructor(hooks:Hooks){super('life-town');this.hooks=hooks}
  preload(){
    const root=import.meta.env.BASE_URL+'town/pixel/'
    this.load.image('town-world',root+'map.png')
    this.load.image('focus-farm-background',root+'focus-farm.png')
    this.load.atlas('worker',root+'worker.png',root+'worker.json')
    for(const name of ['hero','villagers','crops'])this.load.atlas(name,root+name+'.png',root+name+'.json')
    this.load.on('loaderror',()=>this.hooks.failure('小镇绘图暂时未加载完整，请刷新重试。'))
  }
  create(){
    if(['town-world','hero','villagers','crops','focus-farm-background','worker'].some(name=>!this.textures.exists(name))){this.hooks.failure('小镇绘图暂时未加载完整，请刷新重试。');return}
    this.add.image(0,0,'town-world').setOrigin(0).setDisplaySize(WORLD.width,WORLD.height)
    this.garden=this.add.graphics().setDepth(1);this.links=this.add.graphics().setDepth(2);this.ring=this.add.graphics().setDepth(3)
    this.drawPlaza()
    const frames:Record<string,number>={home:0,stage:5,plaza:2,library:0,workshop:1,people:2,guild:3,tools:4,methods:5,market:6,port:7,farm:8}
    for(const [i,p] of PLACES.entries()){
      const target=p.approach!,person=this.add.image(target.x-28,target.y+2,'villagers',String(frames[p.id])).setOrigin(.5,1)
      person.setScale(62/person.height).setDepth(6).setInteractive({useHandCursor:true})
      person.on('pointerdown',()=>this.goTo(p.id))
      this.idleTweens.push(this.tweens.add({targets:person,y:person.y-2,duration:1600+i*71,yoyo:true,repeat:-1,ease:'Sine.easeInOut'}))
      const label=this.add.text(p.x,p.y+27,p.name,{fontFamily:font,fontSize:'16px',fontStyle:'bold',color:'#fff8da',backgroundColor:'#514b34dd',padding:{x:9,y:4}}).setOrigin(.5,0).setDepth(20).setInteractive({useHandCursor:true})
      label.on('pointerdown',()=>this.goTo(p.id));this.labels.set(p.id,label)
      if(!p.interior){
        const hit=this.add.zone(p.x,p.y-68,p.id==='farm'?130:170,p.id==='people'?90:170).setInteractive({useHandCursor:true})
        hit.on('pointerdown',()=>this.goTo(p.id));hit.on('pointerover',()=>this.highlight(p.id));hit.on('pointerout',()=>this.highlight(this.selected))
      }
    }
    for(const [index,direction] of ['south','west','east','north'].entries())this.anims.create({key:'walk-'+direction,frames:Array.from({length:4},(_,i)=>({key:'hero',frame:String(index*4+i)})),frameRate:8,repeat:-1})
    this.shadow=this.add.ellipse(SPAWN.x,SPAWN.y,26,9,0x423d2d,.25).setDepth(12)
    this.player=this.add.sprite(SPAWN.x,SPAWN.y,'hero','0').setOrigin(.5,1).setScale(68/310).setDepth(13)
    this.input.on('pointerdown',(pointer:Phaser.Input.Pointer,objects:Phaser.GameObjects.GameObject[])=>{
      this.game.canvas.focus({preventScroll:true});if(this.blocked||objects.length)return
      this.pendingPlace='';this.route=walkPath(this.player,{x:pointer.worldX,y:pointer.worldY})
      if(this.route.length)this.burst(pointer.worldX,pointer.worldY,'',0)
    })
    const canvas=this.game.canvas;canvas.tabIndex=0;canvas.setAttribute('aria-label','人生小镇地图，方向键或WASD行走，E与附近角色互动')
    const direction:Record<string,[number,number]>={w:[0,-1],arrowup:[0,-1],s:[0,1],arrowdown:[0,1],a:[-1,0],arrowleft:[-1,0],d:[1,0],arrowright:[1,0]}
    const keyName=(event:KeyboardEvent)=>event.code.startsWith('Key')?event.code.slice(3).toLowerCase():event.key.toLowerCase()
    const keyDown=(event:KeyboardEvent)=>{
      const key=keyName(event),delta=direction[key];if(delta)event.preventDefault()
      if(this.blocked||document.activeElement!==canvas)return
      if(delta){this.pressed.add(key);this.route=[];this.pendingPlace='';if(!event.repeat){this.move(this.player.x+delta[0]*4,this.player.y+delta[1]*4);this.hooks.position(this.player.x,this.player.y)}}
      else if(key==='e'&&!event.repeat){const near=PLACES.map(p=>({p,distance:Math.hypot(p.approach!.x-this.player.x,p.approach!.y-this.player.y)})).filter(v=>v.distance<85).sort((a,b)=>a.distance-b.distance)[0]?.p;if(near)this.arrive(near.id)}
    }
    const keyUp=(event:KeyboardEvent)=>this.pressed.delete(keyName(event)),blur=()=>this.pressed.clear()
    canvas.addEventListener('keydown',keyDown);canvas.addEventListener('keyup',keyUp);canvas.addEventListener('blur',blur)
    this.events.once('shutdown',()=>{canvas.removeEventListener('keydown',keyDown);canvas.removeEventListener('keyup',keyUp);canvas.removeEventListener('blur',blur)})
    this.scale.on('resize',()=>this.overview());this.overview();this.highlight('library');this.hooks.position(SPAWN.x,SPAWN.y);this.hooks.ready()
  }
  private fitZoom(){return Math.min(this.scale.width/WORLD.width,this.scale.height/WORLD.height)*.99}
  private drawPlaza(){
    const g=this.add.graphics().setDepth(1)
    g.fillStyle(0x7e8861).fillRect(864,458,152,93)
    g.fillStyle(0xe4d1a0).fillRect(868,458,144,88)
    for(let row=0;row<7;row++)for(let col=0;col<12;col++)g.fillStyle((row+col)%3?0xd7c38f:0xeaddb8).fillRect(872+col*11,462+row*11,10,10)
    g.fillStyle(0x8d6847).fillRect(875,476,8,48).fillRect(997,476,8,48).fillRect(904,474,72,6)
    g.fillStyle(0xead7a4).fillRect(909,480,62,22)
    this.add.text(940,482,'聊聊新发现',{fontFamily:font,fontSize:'11px',color:'#685635'}).setOrigin(.5,0).setDepth(4)
    const seats=[[885,516],[985,516]],colors=[0x728d63,0x98654a]
    for(const [i,p] of seats.entries()){g.fillStyle(colors[i]).fillRect(p[0]-15,p[1]+5,30,7).fillRect(p[0]-12,p[1]+12,4,8).fillRect(p[0]+8,p[1]+12,4,8)}
    for(const [i,x] of [891,980].entries()){
      const person=this.add.image(x,520,'villagers',String(i?7:4)).setOrigin(.5,1).setDepth(5);person.setScale(48/person.height)
      this.idleTweens.push(this.tweens.add({targets:person,y:person.y-2,duration:1900+i*150,yoyo:true,repeat:-1,ease:'Sine.easeInOut'}))
      this.add.text(x,471,i?'有新发现':'聊聊用途',{fontFamily:font,fontSize:'10px',color:'#536547',backgroundColor:'#fff9e8ee',padding:{x:5,y:3}}).setOrigin(.5,0).setDepth(7)
    }
  }
  private readableLabels(){for(const label of this.labels.values())label.setFontSize(Math.max(16,Math.ceil(10/this.cameras.main.zoom)));this.dutyBoard?.setFontSize(Math.max(16,Math.ceil(11/this.cameras.main.zoom)))}
  overview(){const c=this.cameras.main;c.stopFollow();c.setZoom(this.fitZoom());c.centerOn(WORLD.width/2,WORLD.height/2);this.readableLabels()}
  zoom(amount:number){const c=this.cameras.main;c.setZoom(Phaser.Math.Clamp(c.zoom+amount,this.fitZoom(),1.9));if(c.zoom<=this.fitZoom())this.overview();else{c.startFollow(this.player,false,.12,.12);c.centerOn(this.player.x,this.player.y);this.readableLabels()}}
  settings(quiet:boolean,reduced:boolean){this.quiet=quiet;this.reduced=reduced;for(const tween of this.idleTweens)reduced?tween.pause():tween.resume()}
  modal(value:boolean){this.blocked=value;this.route=[];this.pendingPlace='';this.pressed.clear()}
  counts(_counts:Record<string,number|string>){for(const p of PLACES)this.labels.get(p.id)?.setText(p.name)}
  duty(text:string,attention=false){
    if(!this.player)return
    if(!this.dutyBoard){
      const market=PLACES.find(p=>p.id==='market')!
      this.dutyBoard=this.add.text(market.x,market.y-64,'',{fontFamily:font,fontSize:'16px',color:'#fff7dd',backgroundColor:'#526a46ee',padding:{x:8,y:5}}).setOrigin(.5,0).setDepth(21).setInteractive({useHandCursor:true})
      this.dutyBoard.on('pointerdown',()=>{if(!this.blocked)this.hooks.open('market')})
    }
    this.dutyBoard.setText(text).setBackgroundColor(attention?'#8c6038ee':'#526a46ee')
    this.readableLabels()
  }
  goTo(id:string){
    if(this.blocked)return;const p=PLACES.find(p=>p.id===id);if(!p)return
    this.selected=id;this.pendingPlace=id;this.route=walkPath(this.player,p.approach!);this.highlight(id)
    if(!this.route.length){this.pendingPlace='';if(Math.hypot(this.player.x-p.approach!.x,this.player.y-p.approach!.y)<35)this.arrive(id);else this.burst(this.player.x,this.player.y-45,'先走回小路，再来拜访',0)}
  }
  private arrive(id:string){this.pendingPlace='';this.selected=id;this.highlight(id);this.hooks.position(this.player.x,this.player.y);this.burst(this.player.x,this.player.y-40,'你好！',1);this.hooks.open(id)}
  step(dx:number,dy:number){if(this.blocked)return;this.pendingPlace='';this.route=walkPath(this.player,{x:this.player.x+dx*70,y:this.player.y+dy*70})}
  highlight(id:string){const p=PLACES.find(p=>p.id===id);if(!p||!this.ring)return;this.ring.clear().lineStyle(3,0xffe3a3,.85).strokeEllipse(p.approach!.x,p.approach!.y+4,76,27)}
  relations(ids:string[],fromId?:string){if(fromId){this.selected=fromId;this.highlight(fromId)}this.links.clear();const from=PLACES.find(p=>p.id===this.selected);if(!from)return;this.links.lineStyle(3,0xf8ecc0,.8);for(const id of new Set(ids)){const to=PLACES.find(p=>p.id===id);if(!to||to.id===from.id)continue;this.links.beginPath().moveTo(from.x,from.y+15).lineTo(to.x,to.y+15).strokePath();this.links.fillStyle(0xf7e6a1,.9).fillCircle(to.x,to.y+15,6)}}
  growth(counts:Record<string,number>){
    if(!this.player)return;const signature=JSON.stringify(counts);if(signature===this.growthSignature)return;this.growthSignature=signature
    this.growthObjects.forEach(o=>o.destroy());this.growthObjects=[]
    const areas=[{x:235,y:290,n:counts.external_reference||0,label:'收藏线索',color:0xe8cc85},{x:293,y:560,n:counts.personal_understanding||0,label:'本人理解',color:0x79ad7a},{x:635,y:315,n:counts.artifact_index||0,label:'成果档案',color:0xe0a47f},{x:1215,y:678,n:counts.practice_activity||0,label:'实践记录',color:0x86b3c3}]
    for(const a of areas){for(let i=0;i<Math.min(a.n,10);i++){const lamp=this.add.rectangle(a.x+(i%5)*8,a.y+Math.floor(i/5)*10,5,7,a.color).setDepth(8);this.growthObjects.push(lamp)}const label=this.add.text(a.x-12,a.y+26,`${a.label} ${a.n}`,{fontFamily:font,fontSize:'12px',color:'#fff8d6',backgroundColor:'#556748dd',padding:{x:5,y:3}}).setDepth(8);this.growthObjects.push(label)}
  }
  plantBag(count:number){if(!this.garden)return;this.garden.clear();for(let i=0;i<Math.min(count,8);i++){const x=570+i*14,y=285;this.garden.fillStyle(0x547e43).fillRect(x-1,y-6,2,9);this.garden.fillStyle([0xf0c767,0xe39b91,0xc6b0ca][i%3]).fillCircle(x,y-8,4)}}
  farm(state:FarmState){
    if(!this.player)return;const signature=JSON.stringify(state.plots);if(signature===this.farmSignature)return;this.farmSignature=signature
    for(const object of this.crops)object.destroy();this.crops=[]
    for(const [i,plot] of state.plots.entries()){
      const point=PLOT_POINTS[i],stage=cropStage(plot)
      const soil=this.add.ellipse(point.x,point.y+1,23,11,0x735132,.65).setDepth(4);this.crops.push(soil)
      if(plot.crop){const crop=cropInfo(plot.crop),sprite=this.add.image(point.x,point.y,'crops',String(stage*3+crop.column)).setOrigin(.5,1);sprite.setScale([13,20,27,38][stage]/sprite.height).setDepth(5);this.crops.push(sprite)}
      const hit=this.add.zone(point.x,point.y-12,26,35).setDepth(22).setInteractive({useHandCursor:true});hit.on('pointerdown',()=>{if(!this.blocked)this.hooks.open('farm')});this.crops.push(hit)
      if(stage===3){const star=this.add.text(point.x,point.y-44,'✦',{color:'#fff6b5',fontSize:'17px'}).setOrigin(.5).setDepth(6);this.crops.push(star)}
    }
  }
  feedback(place:string,text:string){const p=PLACES.find(p=>p.id===place)||PLACES[0];this.burst(p.x,p.y-40,text,2)}
  burst(x:number,y:number,text:string,tier:number){
    if(!this.reduced)for(let i=0;i<(tier?12:4);i++){const a=i*2.4,spark=this.add.rectangle(x,y,4,4,tier?0xffe3a1:0xf4f0cd).setDepth(40);this.tweens.add({targets:spark,x:x+Math.cos(a)*(26+tier*12),y:y+Math.sin(a)*28-30,alpha:0,angle:80,duration:650,onComplete:()=>spark.destroy()})}
    if(text){const label=this.add.text(x,y-14,text,{fontFamily:font,fontSize:'17px',color:'#fff7d5',backgroundColor:'#556748dd',padding:{x:9,y:5}}).setOrigin(.5).setDepth(41);if(this.reduced)this.time.delayedCall(1100,()=>label.destroy());else this.tweens.add({targets:label,y:y-70,alpha:0,delay:350,duration:950,ease:'Sine.easeOut',onComplete:()=>label.destroy()})}
    this.chime(tier)
  }
  private chime(tier:number){if(this.quiet)return;try{this.audio??=new AudioContext();void this.audio.resume();const osc=this.audio.createOscillator(),gain=this.audio.createGain();osc.connect(gain);gain.connect(this.audio.destination);osc.type='sine';osc.frequency.setValueAtTime(tier>0?740:530,this.audio.currentTime);gain.gain.setValueAtTime(.025,this.audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,this.audio.currentTime+.15);osc.start();osc.stop(this.audio.currentTime+.16)}catch{/* Optional sound. */}}
  update(time:number,delta:number){
    if(!this.player||this.blocked){this.player?.anims.stop();return}
    const keys=this.pressed,focused=document.activeElement===this.game.canvas;let dx=0,dy=0
    if(focused){dx=Number(keys.has('arrowright')||keys.has('d'))-Number(keys.has('arrowleft')||keys.has('a'));dy=Number(keys.has('arrowdown')||keys.has('s'))-Number(keys.has('arrowup')||keys.has('w'))}
    const speed=Math.min(delta,40)*.27,oldX=this.player.x,oldY=this.player.y
    if(dx||dy){this.route=[];this.pendingPlace='';const len=Math.hypot(dx,dy);this.move(this.player.x+dx/len*speed,this.player.y+dy/len*speed)}
    else if(this.route.length){const target=this.route[0],distance=Math.hypot(target.x-this.player.x,target.y-this.player.y);if(distance<speed){this.move(target.x,target.y);this.route.shift()}else this.move(this.player.x+(target.x-this.player.x)/distance*speed,this.player.y+(target.y-this.player.y)/distance*speed);if(!this.route.length&&this.pendingPlace)this.arrive(this.pendingPlace)}
    const mx=this.player.x-oldX,my=this.player.y-oldY,moving=Math.abs(mx)+Math.abs(my)>.1
    if(moving){this.facing=Math.abs(mx)>Math.abs(my)?mx>0?'east':'west':my>0?'south':'north';if(!this.reduced)this.player.play('walk-'+this.facing,true)}else{this.player.anims.stop();this.player.setFrame(String(['south','west','east','north'].indexOf(this.facing)*4))}
    this.shadow.setPosition(this.player.x,this.player.y-1)
    if(time-this.lastPosition>250){this.hooks.position(this.player.x,this.player.y);this.lastPosition=time}
  }
  private move(x:number,y:number){if(isLand(x,this.player.y))this.player.x=x;if(isLand(this.player.x,y))this.player.y=y}
  destroyAudio(){void this.audio?.close();this.audio=undefined}
}
export function createTown(parent:HTMLElement,hooks:Hooks,focusHooks:{open:()=>void;activity:(text:string,frame:string)=>void}){
  const scene=new TownScene(hooks)
  const focusScene=new FocusFarmScene(focusHooks)
  const game=new Phaser.Game({type:Phaser.CANVAS,parent,backgroundColor:'#445d46',pixelArt:true,antialias:false,scene:[scene,focusScene],scale:{mode:Phaser.Scale.RESIZE,width:parent.clientWidth,height:parent.clientHeight},fps:{target:30},render:{roundPixels:true},audio:{noAudio:true}})
  return {game,scene,focusScene}
}
