import {test} from 'node:test'
import assert from 'node:assert/strict'
import {focusCommand} from './focus-command'
test('轮询读到新版本也不会让旧任务编辑稿覆盖新备注',()=>{
 const openedRevision=3,latestPolledRevision=4
 const stale=focusCommand({type:'task-update',id:'task-a',notes:'Original',expectedRevision:openedRevision},latestPolledRevision,'request-edit-a')
 assert.equal(stale.expectedRevision,openedRevision)
 assert.notEqual(stale.expectedRevision,latestPolledRevision)
 assert.equal(stale.requestId,'request-edit-a')
})
test('旧设置稿不能覆盖另一页面已保存的时长',()=>{
 const openedRevision=0,latestPolledRevision=1
 const stale=focusCommand({type:'settings',settings:{focusMinutes:25},expectedRevision:openedRevision},latestPolledRevision,'request-setting-a')
 assert.equal(stale.expectedRevision,0)
 const fresh=focusCommand({type:'pause'},latestPolledRevision,'request-pause-a')
 assert.equal(fresh.expectedRevision,latestPolledRevision)
})
