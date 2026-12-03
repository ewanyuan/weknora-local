import Phaser from 'phaser'
import { cropInfo, cropStage, type FarmState } from './farm-model'

const WIDTH=1200,HEIGHT=800
const beds=Array.from({length:6},(_,i)=>({x:363+i%3*202,y:332+Math.floor(i/3)*140}))
type Hooks={open:()=>void;activity:(text:string,frame:string)=>void}

export class FocusFarmScene extends Phaser.Scene {
  private hooks:Hooks;private worker!:Phaser.GameObjects.Sprite;private shadow!:Phaser.GameObjects.Ellipse
  private crops:Phaser.GameObjects.GameObject[]=[];private farmState:FarmState|null=null;private signature=''
  private working=false;private reduced=false;private elapsed=0;private shown='';private lastReport=0
  constructor(hooks:Hooks){super({key:'life-focus-farm',active:false});this.hooks=hooks}
  create(){
    this.signature='';this.crops=[];this.shown='';this.lastReport=0
    this.add.image(0,0,'focus-farm-background').setOrigin(0).setDisplaySize(WIDTH,HEIGHT)
    this.shadow=this.add.ellipse(290,548,53,16,0x393c2a,.22).setDepth(10)
    this.worker=this.add.sprite(290,550,'worker','10').setOrigin(.5,1).setScale(160/480).setDepth(11)
    const animations:[string,number[],number][]=[['farm-hoe',[0,1,2,3,3,2,0],5],['farm-water',[4,5,6,6,7,4],4],['farm-rest',[10,10,10,11,10,10],1]]
    for(const [key,frames,frameRate] of animations)if(!this.anims.exists(key))this.anims.create({key,frames:frames.map(frame=>({key:'worker',frame:String(frame)})),frameRate,repeat:-1})
    for(const bed of beds){const hit=this.add.zone(bed.x,bed.y,170,108).setDepth(15).setInteractive({useHandCursor:true});hit.on('pointerdown',this.hooks.open)}
    this.scale.on('resize',this.fit,this);this.events.once('shutdown',()=>this.scale.off('resize',this.fit,this));this.fit()
    this.drawCrops();this.applyRest()
  }
  private fit(){const c=this.cameras.main;c.setZoom(Math.min(Math.max(this.scale.width/WIDTH,this.scale.height/HEIGHT),this.scale.width/950));c.centerOn(WIDTH/2,HEIGHT/2)}
  farm(state:FarmState){this.farmState=state;if(this.worker)this.drawCrops()}
  private drawCrops(){
    if(!this.farmState)return
    const signature=JSON.stringify(this.farmState.plots);if(signature===this.signature)return;this.signature=signature
    for(const object of this.crops)object.destroy();this.crops=[]
    for(const [i,plot] of this.farmState.plots.entries()){
      if(!plot.crop)continue
      const bed=beds[i],stage=cropStage(plot),crop=cropInfo(plot.crop)
      for(const [row,col] of [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]]){
        const sprite=this.add.image(bed.x+(col-1)*44,bed.y-14+row*32,'crops',String(stage*3+crop.column)).setOrigin(.5,1)
        sprite.setScale([16,27,40,56][stage]/sprite.height).setDepth(3+row);this.crops.push(sprite)
      }
      if(stage===3){const ready=this.add.text(bed.x+76,bed.y-57,'✦',{fontSize:'22px',color:'#fff2ac',stroke:'#80653a',strokeThickness:2}).setOrigin(.5).setDepth(6);this.crops.push(ready)}
    }
  }
  focus(working:boolean,reduced:boolean){
    if(this.working!==working){this.working=working;this.elapsed=0;this.shown='';this.lastReport=0}
    this.reduced=reduced
    if(!working&&this.worker)this.applyRest()
  }
  private applyRest(){
    this.worker.setTexture('worker','10').setOrigin(.5,1).setScale(160/480).setPosition(290,550)
    this.shadow.setPosition(283,544)
    if(this.reduced)this.worker.anims.stop();else this.worker.play('farm-rest',true)
    this.report('坐下休息',String(this.worker.frame.name))
  }
  private report(label:string,frame:string){this.hooks.activity(label,frame)}
  update(time:number,delta:number){
    if(!this.worker)return
    if(!this.working){if(time-this.lastReport>300){this.lastReport=time;this.report('坐下休息',String(this.worker.frame.name))}return}
    this.elapsed+=Math.min(delta,100)
    const index=Math.floor(this.elapsed/12000)%beds.length,phase=this.elapsed%12000,bed=beds[index]
    const previous=beds[(index+beds.length-1)%beds.length]
    let action='松土',texture='worker',animation='farm-hoe',x=bed.x-64,y=bed.y+65
    if(phase<2000){
      const amount=Phaser.Math.Easing.Sine.InOut(phase/2000)
      x=Phaser.Math.Linear(previous.x-64,x,amount);y=Phaser.Math.Linear(previous.y+65,y,amount)
      action='巡视农田';texture='hero';animation=bed.x>previous.x?'walk-east':'walk-west'
    }else if(phase>=6200){action='浇水';animation='farm-water'}
    if(this.reduced){action='照看农田';x=bed.x-64;y=bed.y+65;texture='worker';animation=''}
    this.worker.setPosition(x,y);this.shadow.setPosition(x-7,y-7)
    if(this.shown!==action){
      this.shown=action;this.worker.anims.stop();this.worker.setTexture(texture,texture==='hero'?'8':this.reduced?'8':action==='浇水'?'4':'0')
      this.worker.setScale(texture==='hero'?122/310:160/480).setOrigin(.5,1)
      if(animation)this.worker.play(animation,true)
    }
    if(time-this.lastReport>300){this.lastReport=time;this.report(action,String(this.worker.frame.name))}
  }
}
