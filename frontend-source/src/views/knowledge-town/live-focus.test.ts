import {test} from 'node:test'
import assert from 'node:assert/strict'
import {focusView,focusClock,type LiveFocus} from './live-focus'
const focus:LiveFocus={state:'focusing',endsAt:160000,checkedAt:100000,serverNow:100000,source:'focus-todo',error:''}
test('真实计时未到期且状态新鲜才劳动；暂停、过期和断连都休息',()=>{
 assert.equal(focusView(focus,102000).working,true);assert.equal(focusView(focus,102000).seconds,58)
 assert.equal(focusView({...focus,state:'idle'},102000).working,false)
 assert.equal(focusView({...focus,state:'unknown'},102000).working,false)
 assert.equal(focusView(focus,116000).working,false)
 assert.equal(focusView({...focus,checkedAt:160000},160000).working,false)
 assert.equal(focusView({...focus,checkedAt:200000},100000).working,false)
 assert.equal(focusView(null,100000).working,false)
 assert.equal(focusClock(1500),'25:00');assert.equal(focusClock(59),'00:59')
})
