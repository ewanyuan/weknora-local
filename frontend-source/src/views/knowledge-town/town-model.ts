export interface TownPlace {
  id: string; name: string; category: string; icon: string; x: number; y: number;
  roof: string; guide: string; greeting: string;
  approach?:{x:number;y:number};
  interior?:boolean;
}
export const WORLD = { width: 1600, height: 1000 }
export const SPAWN = {x:790,y:580}
export const PLOT_POINTS = Array.from({length:6},(_,i)=>({x:1288+(i%3)*26,y:722+Math.floor(i/3)*24}))
export const PLACES: TownPlace[] = [
  {id:'home',name:'家与庭院',category:'本人起点',icon:'🏡',x:150,y:90,approach:{x:110,y:280},interior:true,roof:'#ba846d',guide:'小灯',greeting:'回看自己的角色、方向和眼前的一步。这里先连接本人记录与今天的专注。'},
  { id:'library', name:'知识书屋', category:'全部资料', icon:'📚', x:205,y:265,approach:{x:265,y:280},roof:'#718968',guide:'小知',greeting:'每一本书都通向一段经历。今天想从哪条线索出发？' },
  { id:'methods',name:'研习学堂',category:'问题与理解',icon:'🌳',x:265,y:545,approach:{x:345,y:550},roof:'#76a28b',guide:'阿策',greeting:'带着真实问题读书、找外部参照，再形成判断和小验证。未经验证的想法先保留为假设。' },
  { id:'workshop',name:'成果工坊',category:'成果档案',icon:'🛠️',x:620,y:255,approach:{x:695,y:315},roof:'#c27b57',guide:'阿木',greeting:'这里保存已有成果的档案与入口；成果原件、上线状态和使用反馈分别核对。' },
  {id:'plaza',name:'叽叽喳喳广场',category:'群聊发现',icon:'💬',x:940,y:530,approach:{x:940,y:560},roof:'#d0b079',guide:'阿雀',greeting:'群里刚聊了什么？看看值得读的发现，留个标签，记下想继续关注的话题。'},
  { id:'people',name:'缘分茶馆',category:'人物与往来',icon:'🧑‍🌾',x:775,y:590,approach:{x:850,y:580},roof:'#ba846d',guide:'阿禾',greeting:'从有出处的人物、往来和反馈中看见可以联系的人。知道一个名字，不代表已经认识或合作。' },
  { id:'guild',name:'协作会馆',category:'组织与机构',icon:'🏛️',x:1040,y:310,approach:{x:1100,y:320},roof:'#6f92a6',guide:'青岚',greeting:'每个机构都有自己的入口。先看看来源里写了什么。' },
  {id:'stage',name:'表达舞台',category:'作品与表达',icon:'🎙️',x:915,y:220,approach:{x:840,y:320},interior:true,roof:'#a080a3',guide:'小语',greeting:'把自己的判断和作品带到外部世界。草稿、发表、回应分别留下真实记录。'},
  { id:'tools',name:'资源小铺',category:'资源与借力',icon:'🧰',x:1395,y:325,approach:{x:1460,y:385},roof:'#a080a3',guide:'叮当',greeting:'寻找眼前行动可借助的工具、渠道和资源。收藏、试用和实际可调用分别判断。' },
  { id:'market',name:'机会集市',category:'活动与机会',icon:'🎪',x:1200,y:550,approach:{x:1170,y:590},roof:'#ce9670',guide:'小满',greeting:'活动、赛事和进入条件都能在这里找到。日期与资格要回到原文核对。' },
  { id:'farm',name:'专注农场',category:'项目与实践',icon:'🌱',x:1315,y:750,approach:{x:1220,y:690},roof:'#b99667',guide:'小芽',greeting:'完成专注，作物就会长大。成熟后收获，到小铺出售换取下一季的种子。' },
  { id:'port',name:'远行码头',category:'成长与方向',icon:'⛵',x:420,y:795,approach:{x:485,y:805},roof:'#7b9b8a',guide:'舟舟',greeting:'看看想靠近的方向、外部世界的入口和下一次尝试。探索线索、实际出发和获得结果分别记录。' },
]
export interface TownEntry {
  id: string; kind:'wiki'|'document'; title: string; summary: string; content: string;
  place: string; slug?:string; sourceIds:string[]; relatedSlugs:string[]; updatedAt:string;
  origin:string; parseStatus?:string; knowledgeBaseId?:string; materialKind?:string; recordRole?:string;
}
export interface TownSave {
  version:1; visits:string[]; bag:string[]; direction:string; notes:string; noteTitle:string;
  stars:number; quiet:boolean; reducedMotion:boolean;
  pendingNote:null|{title:string;content:string};
}
export function freshSave():TownSave {
  return { version:1, visits:[],bag:[],direction:'发现值得走的路',notes:'',noteTitle:'今天的新想法',stars:0,quiet:true,reducedMotion:false,pendingNote:null }
}
export function storageKey(user:string, tenant:string|number, kb:string) {
  return `weknora:life-town:v1:${encodeURIComponent(user)}:${encodeURIComponent(String(tenant))}:${encodeURIComponent(kb)}`
}
export function decodeSave(raw:string|null):TownSave {
  if(!raw) return freshSave()
  const d=JSON.parse(raw)
  if(d?.version!==1 || !Array.isArray(d.bag) || !Array.isArray(d.visits)) throw Error('存档格式不兼容')
  const unique=(v:unknown[],limit:number)=>[...new Set(v.filter((x):x is string=>typeof x==='string'&&x.length<500))].slice(0,limit)
  return { version:1,visits:unique(d.visits,PLACES.length).filter(x=>PLACES.some(p=>p.id===x)),bag:unique(d.bag,1000),direction:typeof d.direction==='string'?d.direction.slice(0,180):'发现值得走的路',notes:typeof d.notes==='string'?d.notes.slice(0,20000):'',noteTitle:typeof d.noteTitle==='string'?d.noteTitle.slice(0,80):'今天的新想法',stars:Math.max(0,Math.min(100000,Number(d.stars)||0)),quiet:d.quiet!==false,reducedMotion:!!d.reducedMotion,pendingNote:typeof d.pendingNote?.title==='string'&&typeof d.pendingNote?.content==='string'?{title:d.pendingNote.title.slice(0,200),content:d.pendingNote.content.slice(0,24000)}:null }
}
export function safeTitle(title:unknown):string {
  return typeof title==='string' ? title.replace(/https?:\/\/\S+/g,'').trim().slice(0,160)||'链接收藏' : '未命名资料'
}
export function plainText(text:string):string {
  return text.replace(/<[^>]*>/g,'').replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g,'$2').replace(/\[\[([^\]]+)\]\]/g,'$1').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/^[#>]+\s*/gm,'').replace(/[*`]/g,'').trim()
}
export function placeForPage(page:{category_path?:string[];wiki_path?:string;slug?:string;page_type?:string}):string {
  const category=page.category_path?.[0]||page.wiki_path?.split('/')[1]||''
  const views:Record<string,string>={'growth-direction':'port','questions-understanding':'methods','projects-practice':'farm','works-expression':'workshop','people-opportunities':'people','shared-semantic-contract':'methods'}
  const legacyCategories:Record<string,string>={'人物与机会':'people','工具与表单':'tools'}
  return views[page.slug?.split('/').pop()||'']||legacyCategories[category]||PLACES.find(p=>p.category===category)?.id||'library'
}
export function wikiEntry(page:any):TownEntry {
  const sourceIds=Array.isArray(page.source_refs)?[...new Set<string>(page.source_refs.filter((r:unknown)=>typeof r==='string').map((r:string)=>r.split('|')[0].trim()).filter(Boolean))]:[]
  return { id:`wiki:${page.slug}`,kind:'wiki',title:safeTitle(page.title),summary:plainText(page.summary||''),content:page.content||'',place:placeForPage(page),slug:page.slug,sourceIds,relatedSlugs:Array.isArray(page.out_links)?page.out_links:[],updatedAt:page.updated_at||'',knowledgeBaseId:page.knowledge_base_id,origin:page.page_type==='synthesis'?'整理入口页':'自动整理的Wiki页' }
}
export function documentEntry(doc:any):TownEntry {
  return { id:`document:${doc.id}`,kind:'document',title:safeTitle(doc.title||doc.file_name),summary:plainText(doc.description||''),content:doc.metadata?.content||'',place:doc.custom_metadata?.record_role==='group_digest'?'plaza':doc.custom_metadata?.record_role==='artifact_index'?'workshop':doc.custom_metadata?.material_kind==='personal_understanding'?'methods':doc.custom_metadata?.material_kind==='practice_record'?'farm':'library',sourceIds:[doc.id],relatedSlugs:[],updatedAt:doc.updated_at||'',knowledgeBaseId:doc.knowledge_base_id,materialKind:doc.custom_metadata?.material_kind,recordRole:doc.custom_metadata?.record_role,origin:doc.custom_metadata?.record_role==='artifact_index'?'成果档案':({'external_reference':'外部资料','personal_statement':'本人陈述','personal_understanding':'本人理解','practice_record':'实践记录','artifact_original':'成果原件','discussion_draft':'讨论草案','unclassified':'待识别'}as Record<string,string>)[doc.custom_metadata?.material_kind]||'待识别',parseStatus:doc.parse_status }
}
export function toggleBag(save:TownSave,id:string):boolean {
  const at=save.bag.indexOf(id)
  if(at>=0){save.bag.splice(at,1);return false}
  if(save.bag.length>=1000) throw Error('行囊已满，请先整理收藏')
  save.bag.push(id);return true
}
export function visit(save:TownSave,id:string):boolean {
  if(!PLACES.some(p=>p.id===id)||save.visits.includes(id))return false
  save.visits.push(id);return true
}
export function documentLocation(kb:string, id:string) {
  return {name:'knowledgeBaseDetail',params:{kbId:kb},query:{knowledge_id:id}}
}
export function wikiLocation(kb:string,slug:string) {
  return {name:'knowledgeBaseDetail',params:{kbId:kb},query:{tab:'wiki',slug}}
}
export function isLand(x:number,y:number):boolean {
  if(x<25||y<25||x>1575||y>960)return false
  const north=[[25,25],[1575,25],[1575,850],[1500,870],[1460,820],[1340,850],[1210,810],[1100,785],[1000,740],[955,640],[900,605],[820,620],[745,610],[690,645],[600,625],[520,600],[430,580],[330,570],[230,575],[120,585],[25,550]]
  const inside=(poly:number[][])=>{let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [ax,ay]=poly[i],[bx,by]=poly[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)hit=!hit}return hit}
  const distance=(a:number[],b:number[])=>{const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)}
  const bridge=[[760,620],[780,680],[835,770],[860,810]]
  const onBridge=bridge.slice(1).some((p,i)=>distance(bridge[i],p)<34)
  const dock=x>=220&&x<=595&&y>=740&&y<=845
  const west=[[25,530],[200,560],[230,625],[225,740],[310,830],[440,960],[25,960]]
  if(!inside(north)&&!inside(west)&&!onBridge&&!dock)return false
  const walls=[[65,35,345,238],[485,38,770,230],[835,35,1230,285],[1290,55,1565,308],[145,305,425,525],[1005,350,1390,522],[728,368,825,498],[1345,535,1482,685],[345,580,530,748]]
  return !walls.some(([l,t,r,b])=>x>l&&x<r&&y>t&&y<b)
}
// Breadth-first tile routing avoids walking through houses or the lake.
export function walkPath(from:{x:number;y:number},to:{x:number;y:number}) {
  const step=20,cols=Math.ceil(WORLD.width/step),key=(x:number,y:number)=>y*cols+x
  const sx=Math.round(from.x/step),sy=Math.round(from.y/step),gx=Math.round(to.x/step),gy=Math.round(to.y/step)
  if(!isLand(gx*step,gy*step))return []
  const start=key(sx,sy),goal=key(gx,gy),queue=[start],previous=new Map<number,number>();previous.set(start,start)
  for(let n=0;n<queue.length&&queue.length<5000;n++){
    const cur=queue[n];if(cur===goal)break
    const x=cur%cols,y=Math.floor(cur/cols)
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=x+dx,ny=y+dy,k=key(nx,ny)
      if(previous.has(k)||!isLand(nx*step,ny*step))continue
      previous.set(k,cur);queue.push(k)
    }
  }
  if(!previous.has(goal))return []
  const path=[];for(let cur=goal;cur!==start;cur=previous.get(cur)!){path.unshift({x:(cur%cols)*step,y:Math.floor(cur/cols)*step})}
  return path
}
