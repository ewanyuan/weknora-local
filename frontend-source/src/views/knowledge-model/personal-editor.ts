// Present the personal runtime through the existing remote configuration editor.
// Virtual sections never become files or change the runtime's storage format.
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value))
export const EDITOR_FILES=[
 {path:'model/ontology.yaml',title:'模型用途',group:'模型定义',description:'个人系统的用途与版本。业务定义围绕成长、项目、成果和有出处的判断。'},
 {path:'model/entity-types.yaml',title:'对象类型与边界',group:'模型定义',description:'哪些事物值得建成对象，以及不能由材料标题或上传账号推导的边界。'},
 {path:'model/relation-types.yaml',title:'关系定义',group:'模型定义',description:'关系的含义、适用起点和终点。它们不是每项任务都要走完的流程。'},
 {path:'model/materials.yaml',title:'材料身份与证据规则',group:'模型定义',description:'区分收藏、本人陈述、理解、实践、成果原件和讨论草案；发生状态与核对状态分别维护。'},
 {path:'model/instances.yaml',title:'对象与关系',group:'对象与证据',description:'维护已有线索、关系及逐字引文。原件记载不等于事实已获独立核实。'},
 {path:'model/sources.yaml',title:'原件来源',group:'对象与证据',description:'已绑定的原件与材料身份只读。可回看原件；这里不会复制或改写知识正文。',readonly:true},
 {path:'model/town.yaml',title:'小镇映射',group:'呈现与核对',description:'地点引用同一原件和已发布对象。未整理范围不能显示为没有能力、成果或机会。'},
]
export function toEditorDocs(model:any){
 const o=copy(model.ontology),i=copy(model.instances),t=copy(model.town)
 const {entity_types,relations,material_kinds,exclusions,state_rules,...purpose}=o
 const {sources,...instances}=i
 return {'model/ontology.yaml':purpose,'model/entity-types.yaml':{entity_types},'model/relation-types.yaml':{relations},'model/materials.yaml':{material_kinds,exclusions,state_rules},'model/instances.yaml':instances,'model/sources.yaml':{sources},'model/town.yaml':t}
}
export function fromEditorDocs(editor:any,base:any){
 if(EDITOR_FILES.some(f=>!editor[f.path]))throw Error('模型分类尚未完整载入，请保留输入并刷新。')
 const next=copy(base)
 Object.assign(next.ontology,copy(editor['model/ontology.yaml']),copy(editor['model/entity-types.yaml']),copy(editor['model/relation-types.yaml']),copy(editor['model/materials.yaml']))
 Object.assign(next.instances,copy(editor['model/instances.yaml']),copy(editor['model/sources.yaml']))
 Object.assign(next.town,copy(editor['model/town.yaml']))
 return next
}
const options=(values:Record<string,string>)=>Object.entries(values).map(([value,label])=>({value,label}))
export function editorMetadata(editor:any,focusEntity=''){
 const nodes=editor['model/instances.yaml'].nodes,sources=editor['model/sources.yaml'].sources,types=editor['model/entity-types.yaml'].entity_types,relations=editor['model/relation-types.yaml'].relations
 const labels={name:'名称',description:'用途说明',version:'版本',entity_types:'对象类型',definition:'含义',boundary:'适用边界',relations:'关系类型',from_types:'起点类型',to_types:'终点类型',material_kinds:'材料身份',exclusions:'不建业务对象的名称',state_rules:'证据与状态规则',nodes:'对象',edges:'关系记录',sources:'原件来源',type:'对象类型',subtype:'细分用途',identity_status:'身份识别',assertion_basis:'依据类型',review_status:'事实核对',occurrence_status:'发生状态',evidence_refs:'原文依据',source_id:'引用原件',quote:'逐字引文',note:'补充说明',from:'起点',to:'终点',relation:'关系',qualifier:'限定说明',extraction_mode:'整理方式',recorded_at:'整理时间',places:'小镇地点',entity_types_label:'关联对象类型',subtypes:'关联用途',inspected_source_ids:'本批整理范围',title:'原件标题',material_kind:'材料身份',content_depth:'材料完整程度',id:'内部编号',identity_key:'稳定身份',body_hash:'正文指纹',document_id:'原件编号',knowledge_base_id:'知识库编号',source_locator:'来源定位',summary:'知识概述',aliases:'同一对象的其他名称',steps:'做法步骤',limitations:'适用限制',source_scope:'内容归属',adoption_status:'本人采用',availability:'资源可用性',use_contexts:'用途场景',knowledge_contexts:'参考用途场景',primary_place:'主归属地点',projection_rule:'场所关联规则',evidence_tier:'出处层级',formulation:'表述依据'}
 const source= sources.map((s:any)=>({value:s.id,label:s.title}))
 const subtypes=options({'':'一般对象',tool:'工具',channel:'渠道',concept:'概念',framework:'框架',method:'方法',workflow:'流程',principle:'原则',use_case:'通用用途（未记为本人行动）',case:'案例',book:'书籍作品',game:'游戏作品',self:'本人'})
 return {files:EDITOR_FILES,labels,focus_entity:focusEntity,
  references:{entity:nodes.map((n:any)=>({value:n.id,label:n.name})),source,entity_type:types.map((t:any)=>({value:t.id,label:t.name})),relation_type:relations.map((r:any)=>({value:r.id,label:r.name}))},
  hidden_keys:['id','identity_key','body_hash','document_id','knowledge_base_id','source_locator'],
  locked_keys:['id','identity_key','body_hash','document_id','knowledge_base_id','source_locator','recorded_at','extraction_mode','inspected_source_ids','exclusions'],
  readonly_prefixes:['model/sources.yaml'],protected_record_ids:['person_yuan'],
  field_options:{source_scope:options({external_digest:'外部群聊整理',owned_artifact:'本人作品中的表达',personal_record:'本人记录',personal_statement:'本人陈述',book_reference:'书籍引用'}),adoption_status:options({not_recorded:'尚无本人采用记录',in_use:'本人在用',tested:'已做功能验证',limited:'用途受限',retained:'保留未用'}),availability:options({introduced:'仅有外部介绍',local_ready:'本机可调用',operating:'在运营',limited:'有明确限制',unknown:'可用性待确认'}),use_contexts:options({learning_and_judgment:'理解与判断',content_production:'内容制作',resource_selection:'资源选择',opportunity_validation:'机会验证',project_delivery:'项目实施',collaboration_design:'协作分工'}),knowledge_contexts:options({learning_and_judgment:'理解与判断',content_production:'内容制作',resource_selection:'资源选择',opportunity_validation:'机会验证',project_delivery:'项目实施',collaboration_design:'协作分工'}),identity_status:options({candidate:'身份待确认',resolved:'已识别同一对象'}),assertion_basis:options({user_statement:'本人陈述',source_statement:'原件记载',observed:'实际观察',ai_proposal:'AI提议',ai_inference:'AI推断'}),review_status:options({pending:'待核对',reviewed:'已核对',disputed:'有争议'}),occurrence_status:options({unspecified:'未确定',intended:'意图／准备',in_progress:'进行中',occurred:'已发生',blocked:'受阻',cancelled:'取消'}),subtype:subtypes,subtypes:subtypes.filter(x=>x.value),material_kind:editor['model/materials.yaml'].material_kinds.map((k:any)=>({value:k.id,label:k.name})),content_depth:options({share_stub:'仅分享文字与链接',full_text:'全文',archive:'说明档案'})},
  source_documents:sources,
  record_templates:{'model/instances.yaml/nodes':[{id:'new',name:'新对象（请填写）',type:'resource',subtype:'',identity_status:'candidate',identity_key:'',assertion_basis:'source_statement',review_status:'pending',occurrence_status:'unspecified',evidence_refs:[{source_id:sources[0]?.id||'',quote:''}],note:''}],
   'model/instances.yaml/edges':[{id:'new',from:nodes[0]?.id||'',to:nodes[1]?.id||'',relation:relations[0]?.id||'',qualifier:'',assertion_basis:'source_statement',review_status:'pending',occurrence_status:'unspecified',extraction_mode:'human',recorded_at:new Date().toISOString(),evidence_refs:[{source_id:sources[0]?.id||'',quote:''}],note:''}]}}
}
export function editorHistory(history:any[]){return history.map((h,index)=>({revision:h.revision,new_revision:h.revision,old_revision:index?history[index-1].revision:'',completed_at:h.at,operation:h.action==='initialize'?'seed':h.action,event_key:h.at+'|'+index}))}
export function editorChanges(before:any,after:any,labels:any,parent='',format=(v:any)=>String(v)):string[]{
 if(JSON.stringify(before)===JSON.stringify(after))return []
 if(after===undefined&&before&&typeof before==='object')return editorChanges(before,Array.isArray(before)?[]:{},labels,parent,format)
 if(Array.isArray(after)&&(after.some(v=>v&&typeof v==='object')||before?.some((v:any)=>v&&typeof v==='object'))){
  const removed=(before||[]).flatMap((v:any,index:number)=>{const name=v.name||v.title||parent+' / 原第'+(index+1)+'项';if(v.id&&!after.some(x=>x.id===v.id))return ['删除：'+name,...editorChanges(v,{},labels,name,format)];if(!v.id&&index>=after.length)return editorChanges(v,{},labels,name,format);return []})
  return [...removed,...after.flatMap((v:any,index:number)=>{const old=v.id?before?.find((x:any)=>x.id===v.id):before?.[index],name=v.name||v.title||parent+' / 第'+(index+1)+'项';return old===undefined?['新增：'+name,...editorChanges({},v,labels,name,format)]:editorChanges(old,v,labels,name,format)})]
 }
 if(after&&typeof after==='object'&&!Array.isArray(after))return [...new Set([...Object.keys(before||{}),...Object.keys(after)])].flatMap(k=>editorChanges(before?.[k],after[k],labels,[parent,labels[k]||k].filter(Boolean).join(' / '),format))
 const text=(v:any)=>Array.isArray(v)?v.map(format).join('、'):format(v)
 return [parent+'：'+(before===undefined?'未设置':text(before))+' → '+(after===undefined?'已移除':text(after))]
}
