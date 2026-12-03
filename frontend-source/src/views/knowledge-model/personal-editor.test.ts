import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {toEditorDocs,fromEditorDocs,editorMetadata,editorHistory,editorChanges} from './personal-editor'
const seed=JSON.parse(fs.readFileSync(new URL('../../../../semantic-seed/model.json',import.meta.url),'utf8'))
test('remote editor adapter preserves the complete runtime and its serialized revision input',()=>{
 const text=JSON.stringify(seed),editor=toEditorDocs(seed),restored=fromEditorDocs(editor,seed)
 assert.equal(JSON.stringify(restored),text)
 const future=structuredClone(seed);future.ontology.future_rule={retain:['unknown',{text:'原值'}]};future.instances.future_binding='keep';future.town.future_view=true
 const view=toEditorDocs(future);view['model/ontology.yaml'].description+=' 增量。'
 const changed=fromEditorDocs(view,future)
 assert.deepEqual(changed.ontology.future_rule,future.ontology.future_rule);assert.equal(changed.instances.future_binding,'keep');assert.equal(changed.town.future_view,true)
 assert.deepEqual(changed.instances.sources,future.instances.sources);assert.equal(JSON.stringify(seed),text)
})
test('one edited quote maps only to its original record and preview shows actual old/new text',()=>{
 const editor=toEditorDocs(seed),after=structuredClone(editor),n=after['model/instances.yaml'].nodes[0],original=n.evidence_refs[0].quote
 n.evidence_refs[0].quote='新引文（尚需检查原件）'
 const runtime=fromEditorDocs(after,seed)
 assert.equal(runtime.instances.nodes[0].evidence_refs[0].quote,n.evidence_refs[0].quote)
 assert.deepEqual(runtime.instances.edges,seed.instances.edges)
 const lines=editorChanges(editor,after,{quote:'逐字引文',evidence_refs:'原文依据'})
 assert(lines.some(l=>l.includes(original)&&l.includes(n.evidence_refs[0].quote)));assert(!lines.some(l=>l.startsWith('新增')))
})
test('editor exposes actual source references, protected identity and useful history/deletion preview',()=>{
 const metadata=editorMetadata(toEditorDocs(seed),'org_china_eastern')
 assert.equal(metadata.references.entity.length,25);assert.equal(metadata.references.source.length,22);assert.equal(metadata.focus_entity,'org_china_eastern')
 assert(metadata.protected_record_ids.includes('person_yuan'));assert(metadata.readonly_prefixes.includes('model/sources.yaml'))
 assert(metadata.field_options.subtypes.some(x=>x.value==='tool'&&x.label==='工具'));assert(!metadata.field_options.subtypes.some(x=>x.value===''))
 assert.equal(metadata.record_templates['model/instances.yaml/nodes'][0].identity_key,'');assert.equal(metadata.record_templates['model/instances.yaml/nodes'][0].review_status,'pending')
 assert(editorChanges([{id:'a',name:'末条'}],[],{}).includes('删除：末条'))
 const h=editorHistory([{revision:'v1',at:'2026-10-12T00:00:00Z',action:'initialize'},{revision:'v2',at:'2026-10-12T01:00:00Z',action:'publish'},{revision:'v1',at:'2026-10-12T02:00:00Z',action:'restore'}])
 assert.equal(h[0].operation,'seed');assert.equal(h[2].operation,'restore');assert.equal(h[2].old_revision,'v2')
 assert.equal(h.length,3);assert.equal(h[0].completed_at,'2026-10-12T00:00:00Z');assert.equal(new Set(h.map(x=>x.event_key)).size,3)
})
test('publication preview includes all new relationship endpoints, status and exact quotation',()=>{
 const edge={id:'new',from:'person_yuan',to:'org_china_eastern',relation:'role_in',review_status:'pending',evidence_refs:[{source_id:'source_test',quote:'完整逐字引文'}]}
 const lines=editorChanges([], [edge],{from:'起点',to:'终点',relation:'关系',review_status:'事实核对',quote:'逐字引文'})
 for(const text of ['person_yuan','org_china_eastern','role_in','pending','完整逐字引文'])assert(lines.some(l=>l.includes(text)))
})
test('deleting a relationship shows its former endpoints, state and full evidence before publication',()=>{
 const edge={id:'existing',from:'person_yuan',to:'org_china_eastern',relation:'role_in',review_status:'pending',evidence_refs:[{source_id:'source_test',quote:'被删关系的完整原文依据'}]}
 const lines=editorChanges([edge],[],{from:'起点',to:'终点',relation:'关系',review_status:'事实核对',quote:'逐字引文'})
 for(const text of ['person_yuan','org_china_eastern','role_in','pending','source_test','被删关系的完整原文依据'])assert(lines.some(l=>l.includes(text)))
 assert(lines.some(l=>l.includes('已移除')))
})
