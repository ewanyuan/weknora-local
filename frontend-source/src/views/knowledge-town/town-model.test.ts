import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PLACES, SPAWN, freshSave, decodeSave, storageKey, toggleBag, visit, isLand, walkPath, wikiEntry, documentEntry, safeTitle, documentLocation, wikiLocation } from './town-model'
import { resolveNote, NotCreatedError } from './note-workflow'

test('正式小镇采用十二个规划场所，旧来访与行囊继续保留',()=>{
  assert.deepEqual(PLACES.map(p=>p.name),['家与庭院','知识书屋','研习学堂','成果工坊','叽叽喳喳广场','缘分茶馆','协作会馆','表达舞台','资源小铺','机会集市','专注农场','远行码头'])
  assert.equal(new Set(PLACES.map(p=>p.id)).size,12)
  const old={...freshSave(),visits:['people','tools','methods','farm','market'],bag:['document:old-source'],stars:7}
  assert.deepEqual(decodeSave(JSON.stringify(old)),old)
  assert.equal(wikiEntry({slug:'legacy-tools',category_path:['工具与表单']}).place,'tools')
  assert.equal(wikiEntry({slug:'legacy-people',category_path:['人物与机会']}).place,'people')
})

test('存档按用户、空间和知识库隔离；坏存档不能被当成新存档',()=>{
  const keys=[storageKey('u1',1,'kb'),storageKey('u2',1,'kb'),storageKey('u1',2,'kb'),storageKey('u1',1,'kb2')]
  assert.equal(new Set(keys).size,4)
  assert.throws(()=>decodeSave('{broken'))
  assert.throws(()=>decodeSave('{"version":2,"bag":[],"visits":[]}'))
  const old=freshSave();old.notes='未完成的想法';old.pendingNote={title:'保存中的手记',content:'真实内容'}
  assert.deepEqual(decodeSave(JSON.stringify(old)),old)
})
test('行囊与来访只修改小镇存档，不修改原资料',()=>{
  const save=freshSave(),entry=wikiEntry({slug:'人物/一位作者',title:'一位作者',category_path:['人物'],source_refs:['original'],out_links:['组织/协会']})
  const before=JSON.stringify(entry)
  assert.equal(toggleBag(save,entry.id),true);assert.equal(toggleBag(save,entry.id),false)
  assert.deepEqual(save.bag,[]);assert.equal(JSON.stringify(entry),before)
  assert.equal(visit(save,'people'),true);assert.equal(visit(save,'people'),false);assert.equal(visit(save,'unknown'),false)
  assert.deepEqual(save.visits,['people'])
})
test('每个地点都能沿陆地往返，不穿过房屋或湖泊',()=>{
  const start=SPAWN
  for(const p of PLACES){
    const target=p.approach||{x:p.x+80,y:p.y+48},path=walkPath(start,target)
    assert.ok(path.length>0,`${p.id} has a path`)
    assert.ok(path.every(v=>isLand(v.x,v.y)),`${p.id} stays on land`)
    assert.ok(walkPath(path.at(-1)!,start).length>0,`${p.id} return path`)
  }
  assert.equal(walkPath(start,{x:800,y:900}).length,0)
})
test('Wiki 归类、来源与原文入口保留；自动整理不冒充用户记录',()=>{
  for(const p of PLACES.filter(p=>p.id!=='library'))assert.equal(wikiEntry({slug:p.id,title:p.name,category_path:[p.category]}).place,p.id)
  const entry=wikiEntry({slug:'人物/作者',title:'作者',source_refs:['doc'],out_links:['组织/机构'],last_edit_source:'pipeline'})
  assert.equal(entry.origin,'自动整理的Wiki页');assert.deepEqual(entry.sourceIds,['doc'])
  assert.deepEqual(documentLocation('kb','doc').query,{knowledge_id:'doc'})
  assert.deepEqual(wikiLocation('kb',entry.slug!).query,{tab:'wiki',slug:'人物/作者'})
  assert.deepEqual(wikiEntry({slug:'old',title:'旧页',source_refs:['doc|原文标题','doc']}).sourceIds,['doc'])
  assert.equal(safeTitle('资料 https://example.org/share?token=secret'),'资料')
})
const note={title:'独立标题',content:'用户真实原稿'},record={id:'saved',parse_status:'pending'}
test('外部第一人称仍是收藏；成果档案没有变成果原件；两库保留来源',()=>{
  const capture=documentEntry({id:'capture',knowledge_base_id:'reference',title:'我建了11000篇文献知识库',custom_metadata:{material_kind:'external_reference',record_role:'capture'}})
  assert.equal(capture.origin,'外部资料');assert.equal(capture.knowledgeBaseId,'reference');assert.equal(capture.place,'library')
  const archive=documentEntry({id:'archive',knowledge_base_id:'personal',title:'已上线项目的说明',custom_metadata:{material_kind:'practice_record',record_role:'artifact_index'}})
  assert.equal(archive.place,'workshop');assert.equal(archive.materialKind,'practice_record');assert.equal(archive.recordRole,'artifact_index')
  const understanding=wikiEntry({slug:'synthesis/questions-understanding',page_type:'synthesis',knowledge_base_id:'personal',title:'理解入口'})
  assert.equal(understanding.place,'methods');assert.equal(understanding.origin,'整理入口页')
})
test('第一次保存读回原稿后才报告成功',async()=>{
  let posts=0,reads=0
  assert.deepEqual(await resolveNote(note,false,{create:async()=>{posts++;return record},confirm:async()=>null,read:async()=>{reads++;return {content:note.content}}}),record)
  assert.equal(posts,1);assert.equal(reads,1)
})
test('服务器已写入但响应断开时，通过只读确认恢复，不再 POST',async()=>{
  let posts=0,checks=0
  const result=await resolveNote(note,false,{create:async()=>{posts++;throw Error('connection lost')},confirm:async()=>{checks++;return record},read:async()=>({content:note.content})})
  assert.equal(posts,1);assert.equal(checks,1);assert.deepEqual(result,record)
})
test('刷新后未确认的手记只检查保存结果，即使暂时查不到也不重写',async()=>{
  let posts=0
  await assert.rejects(()=>resolveNote(note,true,{create:async()=>{posts++;return record},confirm:async()=>null,read:async()=>({content:note.content})}))
  assert.equal(posts,0)
})
test('内容不一致且无法确认时不报成功',async()=>{
  await assert.rejects(()=>resolveNote(note,false,{create:async()=>record,confirm:async()=>null,read:async()=>({content:'other'})}))
})
test('已证明尚未提交的失败保留类型，界面可以解锁原稿',async()=>{
  const failure=new NotCreatedError('标签读取失败，未提交')
  await assert.rejects(()=>resolveNote(note,false,{create:async()=>{throw failure},confirm:async()=>null,read:async()=>({content:note.content})}),e=>e===failure)
})
