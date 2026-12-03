import newSystem from '@/new-system.json'
import { get,put,post } from '@/utils/request'
import { getKnowledgeBaseById, listKnowledgeFiles, createManualKnowledge, listKnowledgeTags } from '@/api/knowledge-base'
import { listWikiPages, getWikiStats } from '@/api/wiki'
import { documentEntry, wikiEntry, type TownEntry } from './town-model'
import { NotCreatedError } from './note-workflow'

export interface TownCatalog { name:string;entries:TownEntry[];documentCount:number;wikiCount:number;loadedAt:string }
async function loadOneCatalog(kb:string):Promise<TownCatalog>{
  const [base,firstDocs]=await Promise.all([getKnowledgeBaseById(kb),listKnowledgeFiles(kb,{page:1,page_size:100})])
  const [firstWiki,stats]=base.data.indexing_strategy?.wiki_enabled
    ? await Promise.all([listWikiPages(kb,{page:1,page_size:100,sort_by:'wiki_path',sort_order:'asc'}),getWikiStats(kb)])
    : [{pages:[],total:0},{total_pages:0}]
  const wikiBody=firstWiki.data||firstWiki,statsBody=stats.data||stats
  const docs=firstDocs.data||[],pages=wikiBody.pages||[]
  const wikiTotal=wikiBody.total||0,docTotal=firstDocs.total||0
  if(wikiTotal>10000||docTotal>10000)throw Error('资料较多，请先选择一个较小的知识库')
  const requests:(()=>Promise<any>)[]=[]
  for(let page=2;page<=Math.ceil(wikiTotal/100);page++)requests.push(()=>listWikiPages(kb,{page,page_size:100,sort_by:'wiki_path',sort_order:'asc'}).then(r=>pages.push(...(r.data||r).pages)))
  for(let page=2;page<=Math.ceil(docTotal/100);page++)requests.push(()=>listKnowledgeFiles(kb,{page,page_size:100}).then(r=>docs.push(...r.data)))
  // Bound concurrent requests even when the library grows.
  for(let i=0;i<requests.length;i+=4)await Promise.all(requests.slice(i,i+4).map(run=>run()))
  const entries=[...pages.map((p:any)=>wikiEntry({...p,knowledge_base_id:kb})),...docs.map(documentEntry)]
  if(new Set(docs.map((d:any)=>d.id)).size!==docTotal||new Set(pages.map((p:any)=>p.slug)).size!==wikiTotal)throw Error('资料分页尚未完整，请刷新重试')
  return {name:base.data.name,entries:[...new Map(entries.map(e=>[e.id,e])).values()],documentCount:docTotal,wikiCount:statsBody.total_pages,loadedAt:new Date().toISOString()}
}
export async function loadOriginal(kb:string,id:string):Promise<TownEntry>{
  const response=await get(`/api/v1/knowledge/${encodeURIComponent(id)}`)
  if(response.data.knowledge_base_id!==kb)throw Error('原文不属于当前知识库')
  return documentEntry(response.data)
}
export async function saveTownNote(kb:string,title:string,content:string,isCurrent:()=>boolean){
  if(!isCurrent())throw new NotCreatedError('当前账号或知识库已改变，本次尚未保存。')
  let response
  try{response=await listKnowledgeTags(kb,{page_size:100})}catch{throw new NotCreatedError('未能读取知识库标签，本次尚未保存，原稿已保留。')}
  const tags=response.data?.data||[]
  const names=['身份:讨论草案','归属:本人']
  const tag_ids=tags.filter((t:any)=>names.includes(t.name)).map((t:any)=>t.id)
  if(tag_ids.length!==names.length)throw new NotCreatedError('讨论草案的身份标签尚未齐全，本次未保存，原稿已保留。')
  if(!isCurrent())throw new NotCreatedError('当前账号或知识库已改变，本次尚未保存。')
  let result
  try{result=await createManualKnowledge(kb,{title,content,status:'draft',tag_ids})}catch(error){
    const status=(error as {status?:number}).status
    // Only auth admission rejects prove that the manual-create handler never ran.
    // Validation errors can occur after insertion, so remain uncertain.
    if(status===401||status===403)throw new NotCreatedError('知识库未接受这次保存，请检查访问权限，原稿已保留。')
    throw error
  }
  if(!result.data?.id)throw Error('尚未取得资料编号')
  await put(`/api/v1/knowledge/${result.data.id}`,{custom_metadata:{material_kind:'discussion_draft',owner:'本人',creation_mode:'user_authored',source_type:'user_note',source_locator:`knowledge:${result.data.id}`}})
  await post('/api/v1/knowledge/folder',{kb_id:kb,knowledge_ids:[result.data.id],folder_path:'讨论草案'})
  return result.data as {id:string;parse_status:string}
}
export async function confirmTownNote(kb:string,title:string,content:string){
  const response=await listKnowledgeFiles(kb,{page:1,page_size:100,keyword:title})
  for(const doc of response.data||[]){
    if(doc.title!==title)continue
    const entry=await loadOriginal(kb,doc.id)
    if(entry.content===content){
      if(entry.materialKind!=='discussion_draft'){
        if(doc.parse_status!=='draft'||!doc.tags?.some((t:any)=>t.name==='身份:讨论草案')||doc.custom_metadata?.material_kind)continue
        await put(`/api/v1/knowledge/${doc.id}`,{custom_metadata:{...(doc.custom_metadata||{}),material_kind:'discussion_draft',owner:'本人',creation_mode:'user_authored',source_type:'user_note',source_locator:`knowledge:${doc.id}`}})
      }
      if(doc.folder_path!=='讨论草案')await post('/api/v1/knowledge/folder',{kb_id:kb,knowledge_ids:[doc.id],folder_path:'讨论草案'})
      return {id:doc.id,parse_status:entry.parseStatus||'pending'}
    }
  }
  return null
}

export async function loadTownCatalog(_kb:string):Promise<TownCatalog>{
 const scopes=await Promise.all([loadOneCatalog(newSystem.personalKB),loadOneCatalog(newSystem.referenceKB)])
 return {name:'知识与实践 · 参考与情报',entries:scopes.flatMap(s=>s.entries),documentCount:scopes.reduce((n,s)=>n+s.documentCount,0),wikiCount:scopes.reduce((n,s)=>n+s.wikiCount,0),loadedAt:new Date().toISOString()}
}
export interface GrowthRecord {id:string;knowledgeBaseId:string;title:string;kind:string;role:string;review:string;legacyId:string;depth:string}
export interface TownGrowth {counts:Record<string,number>;records:GrowthRecord[];history:{at:string;counts:Record<string,number>;added:number;removed:number}[];basis:string}
export function loadTownGrowth(){return get<TownGrowth>(`/api/v1/group-plaza/growth?kb=${newSystem.personalKB}`)}
export function flagClassification(id:string,note:string){return put(`/api/v1/group-plaza/classification-review?kb=${newSystem.personalKB}`,{id,note})}
