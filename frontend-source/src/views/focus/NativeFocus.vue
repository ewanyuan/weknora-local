<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { GLOBAL_USER_GUIDE_KEY } from '@/config/contextualGuides'
import { useRouter } from 'vue-router'


import { focusClock } from '../knowledge-town/live-focus'
import { type FocusTask, type FocusSettings, type FocusList } from './use-native-focus'
import { useFocusContext } from './focus-context'
import { focusTaskIds, focusTaskTitles } from './focus-session'
const router=useRouter()
const {kb,session,model}=useFocusContext()
const {snapshot,busy,error,pending,now,seconds,storageOK,conflict,refresh,act,retry}=model
const editRevision=ref(0),settingsRevision=ref(0)
const list=ref('all'),tag=ref(''),historyLimit=ref(8),query=ref(''),newTitle=ref(''),newList=ref(''),selected=ref<string[]>([]),editing=ref<FocusTask|null>(null),dialog=ref<HTMLDialogElement>(),showSettings=ref(false),preferDefaultList=ref(true)
const draft=reactive({title:'',notes:'',listId:'inbox',priority:0,due:''}),settings=reactive<FocusSettings>({focusMinutes:25,breakMinutes:5,longBreakMinutes:15,longBreakEvery:4}),manualDraft=reactive({minutes:25,taskId:'',completedAtLocal:''}),showManual=ref(false)
const active=computed(()=>snapshot.value?.active),completed=computed(()=>[...(snapshot.value?.sessions.filter(s=>s.mode==='focus'&&s.status==='completed')||[]),...(snapshot.value?.history||[])])
const imported=computed(()=>snapshot.value?.imports?.[0]),manualCount=computed(()=>completed.value.filter(s=>s.manual).length)
const shortName=(item:FocusList)=>item.name.split(/[（(]/)[0]
const listName=(id:string)=>shortName(snapshot.value?.lists.find(l=>l.id===id)||{id:'',name:''})
const listCount=(id:string)=>snapshot.value?.tasks.filter(t=>t.listId===id&&!t.done&&!t.archived).length||0
const isRootList=(item:FocusList)=>!item.folderId||!snapshot.value?.folders?.some(f=>f.id===item.folderId)
const rootLists=computed(()=>snapshot.value?.lists.filter(isRootList)||[])
const matrixLists=computed(()=>snapshot.value?.lists.filter(l=>!isRootList(l))||[])
const defaultListId=()=>snapshot.value?.lists.find(l=>shortName(l)==='重要不紧急'||l.name.startsWith('重要不紧急'))?.id||'all'
function applyDefaultList(){list.value=defaultListId();preferDefaultList.value=false}
function showTaskListName(task:FocusTask){return list.value!==task.listId}
function hasTaskMeta(task:FocusTask){return !!(task.priority||task.due||showTaskListName(task)||task.tagIds?.length)}
const day=(stamp:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date(stamp))
function toShanghaiInput(stamp:number){
 const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(stamp))
 const g=Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,p.value]))
 return `${g.year}-${g.month}-${g.day}T${g.hour}:${g.minute}`
}
function fromShanghaiInput(value:string){
 if(!value)return Date.now()
 const raw=value.length===16?value+':00':value
 const stamp=Date.parse(raw+'+08:00')
 return Number.isFinite(stamp)?stamp:Date.now()
}
function openManual(){
 showManual.value=!showManual.value
 if(showManual.value){manualDraft.minutes=25;manualDraft.taskId='';manualDraft.completedAtLocal=toShanghaiInput(now.value)}
}
function listSharePct(minutes:number){
 const total=ledger.value?.today.minutes||0
 return total?Math.round(minutes/total*100):0
}
function signedDelta(n:number|undefined){
 const v=n??0
 return (v>=0?'超出 ':'还差 ')+Math.abs(v)
}
const todayMinutes=computed(()=>Math.round(completed.value.filter(s=>day(s.completedAt)===day(now.value)).reduce((n,s)=>n+s.durationMs,0)/60000))
const totalMinutes=computed(()=>Math.round(completed.value.reduce((n,s)=>n+s.durationMs,0)/60000))
const ledger=computed(()=>{
 if(snapshot.value?.ledger)return snapshot.value.ledger
 const goal=100
 const keys=[] as string[]
 for(let i=6;i>=0;i--)keys.push(day(now.value-i*86400000))
 const todayKey=day(now.value)
 if(keys[keys.length-1]!==todayKey){keys.shift();keys.push(todayKey)}
 const listById=new Map((snapshot.value?.lists||[]).map(l=>[l.id,l]))
 const taskById=new Map((snapshot.value?.tasks||[]).map(t=>[t.id,t]))
 const buckets=new Map(keys.map(k=>[k,{date:k,minutes:0,count:0,byList:{} as Record<string,{listId:string;name:string;minutes:number}>}]))
 for(const r of completed.value){
  const key=day(r.completedAt);const b=buckets.get(key);if(!b)continue
  const minutes=r.durationMs/60000;b.minutes+=minutes;b.count+=1
  const ids=r.taskIds?.length?r.taskIds:(r.taskId?[r.taskId]:[])
  const shares=ids.length?ids.map(id=>({id,minutes:minutes/ids.length})):[{id:null as string|null,minutes}]
  for(const share of shares){
   const task=share.id?taskById.get(share.id):null
   const listId=task?.listId||'unassigned'
   const name=(listById.get(listId)?.name||'').split(/[（(]/)[0]||(listId==='unassigned'?'未指定任务':'未命名清单')
   const row=b.byList[listId]||(b.byList[listId]={listId,name,minutes:0});row.minutes+=share.minutes
  }
 }
 const last7=keys.map(k=>{const b=buckets.get(k)!;const minutes=Math.round(b.minutes);return {date:k,minutes,count:b.count,goalMinutes:goal,delta:minutes-goal,byList:Object.values(b.byList).map(x=>({...x,minutes:Math.round(x.minutes)})).sort((a,c)=>c.minutes-a.minutes)}})
 const weekMinutes=last7.reduce((n,d)=>n+d.minutes,0)
 const weekGoalMinutes=goal*7
 const startStamp=Date.parse(last7[0].date+'T12:00:00+08:00')
 const prevKeys=[] as string[]
 for(let i=7;i>=1;i--)prevKeys.push(day(startStamp-i*86400000))
 let prev7Minutes=0
 for(const r of completed.value){if(prevKeys.includes(day(r.completedAt)))prev7Minutes+=r.durationMs/60000}
 prev7Minutes=Math.round(prev7Minutes)
 return {timeZone:'Asia/Shanghai',goalMinutes:goal,today:last7[last7.length-1],last7,weekMinutes,weekGoalMinutes,weekDelta:weekMinutes-weekGoalMinutes,prev7Minutes,prev7Delta:weekMinutes-prev7Minutes,gapDays:last7.filter(d=>d.count===0).map(d=>d.date),updatedAt:now.value}
})
async function submitManual(){
 if(disabled.value)return
 const minutes=Math.round(Number(manualDraft.minutes))
 const payload:Record<string,unknown>={type:'manual-add',minutes,completedAt:fromShanghaiInput(manualDraft.completedAtLocal)}
 if(manualDraft.taskId)payload.taskId=manualDraft.taskId
 if(await act(payload)){manualDraft.minutes=25;manualDraft.taskId='';manualDraft.completedAtLocal=toShanghaiInput(now.value);showManual.value=false}
}
const doneCount=computed(()=>snapshot.value?.tasks.filter(t=>t.done).length||0)
const tasks=computed(()=>snapshot.value?.tasks.filter(t=>(list.value==='archive'?t.archived:list.value==='done'?t.done&&!t.archived:!t.done&&!t.archived&&(list.value==='all'||t.listId===list.value))&&(!tag.value||t.tagIds?.includes(tag.value))&&(!query.value||`${t.title} ${t.notes}`.toLowerCase().includes(query.value.toLowerCase()))).sort((a,b)=>b.priority-a.priority||(a.due||'9999').localeCompare(b.due||'9999')||a.createdAt-b.createdAt)||[])
const selectedTasks=computed(()=>snapshot.value?.tasks.filter(t=>selected.value.includes(t.id)&&!t.done&&!t.archived)||[])
const activeTaskIds=computed(()=>focusTaskIds(active.value)),activeTaskTitles=computed(()=>focusTaskTitles(active.value))
const timerTitle=computed(()=>!active.value?'自由专注':active.value.status==='paused'?'已暂停':active.value.mode==='break'?'正在休息':'正在专注')
function toggleTask(id:string){selected.value=selected.value.includes(id)?selected.value.filter(value=>value!==id):[...selected.value,id]}
const menuFor=ref<string|null>(null)
function isOpenTask(task:FocusTask){return !task.done&&!task.archived}
function rowSelect(task:FocusTask){if(!isOpenTask(task))return;toggleTask(task.id)}
function onRowClick(task:FocusTask,event:MouseEvent){const target=event.target as HTMLElement;if(target.closest('button,input,a,label,.row-menu,.task-title'))return;rowSelect(task)}
function startLabel(){return selectedTasks.value.length>1?'开始并行':'开始专注'}
async function completeTask(task:FocusTask){if(disabled.value)return;selected.value=selected.value.filter(id=>id!==task.id);menuFor.value=null;await act({type:'task-update',id:task.id,done:true})}
async function archiveTask(task:FocusTask){if(disabled.value||activeTaskIds.value.includes(task.id))return;menuFor.value=null;await act({type:'task-update',id:task.id,archived:!task.archived})}
async function undoDone(task:FocusTask){if(disabled.value)return;await act({type:'task-update',id:task.id,done:false})}
onMounted(()=>{try{localStorage.setItem(GLOBAL_USER_GUIDE_KEY,'1')}catch(_){/* ignore */}})

const heading=computed(()=>list.value==='all'?'全部任务':list.value==='done'?'已完成':list.value==='archive'?'已归档':shortName(snapshot.value?.lists.find(l=>l.id===list.value)||{id:'',name:'任务'}))
const disabled=computed(()=>busy.value||!!pending.value||!snapshot.value||!storageOK.value)
const timerLabel=computed(()=>active.value?(active.value.status==='paused'?'已暂停':active.value.mode==='focus'?'正在专注':'正在休息'):'自由专注')
const timerValue=computed(()=>active.value?focusClock(seconds.value):focusClock((snapshot.value?.settings.focusMinutes||25)*60))
const progress=computed(()=>active.value?Math.min(1,seconds.value*1000/active.value.durationMs):1)
const allRecent=computed(()=>[...(snapshot.value?.sessions||[]),...(snapshot.value?.history||[])].sort((a,b)=>b.completedAt-a.completedAt))
const recent=computed(()=>allRecent.value.slice(0,historyLimit.value))
const time=(stamp:number)=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(stamp))
async function addTask(){if(await act({type:'task-add',title:newTitle.value,listId:snapshot.value?.lists.some(l=>l.id===list.value)?list.value:'inbox'})){newTitle.value='';if(['done','archive'].includes(list.value))applyDefaultList();tag.value=''}}
async function addList(){if(await act({type:'list-add',name:newList.value}))newList.value=''}
const canDeleteList=(item:FocusList)=>item.id!=='inbox'&&isRootList(item)
async function deleteList(item:FocusList){if(!canDeleteList(item))return;if(!window.confirm('删除后任务会回到收件箱'))return;const id=item.id;if(await act({type:'list-delete',id})){if(list.value===id)applyDefaultList()}}
function edit(task:FocusTask){editing.value=task;editRevision.value=snapshot.value?.revision||0;Object.assign(draft,{title:task.title,notes:task.notes,listId:task.listId,priority:task.priority,due:task.due});void nextTick(()=>{if(!dialog.value?.open)dialog.value?.showModal()})}
function loadLatestTask(){const task=snapshot.value?.tasks.find(t=>t.id===editing.value?.id);if(task)edit(task)}
async function saveTask(){if(editing.value&&await act({type:'task-update',id:editing.value.id,...draft,expectedRevision:editRevision.value})){dialog.value?.close();editing.value=null}}
async function start(mode:'focus'|'break'){await act({type:'start',mode,taskIds:mode==='focus'?selectedTasks.value.map(task=>task.id):[]})}
function loadSettings(){if(snapshot.value){Object.assign(settings,snapshot.value.settings);settingsRevision.value=snapshot.value.revision}}
function openSettings(){loadSettings();showSettings.value=!showSettings.value}
watch(session,()=>{selected.value=[];menuFor.value=null;preferDefaultList.value=true;list.value='all';tag.value='';historyLimit.value=8;dialog.value?.close();showSettings.value=false})
watch(()=>snapshot.value?.lists,()=>{if(preferDefaultList.value&&snapshot.value?.lists?.length)applyDefaultList()},{immediate:true})
function chooseList(id:string){preferDefaultList.value=false;list.value=id}
</script>

<template>
 <main class="focus-page">
  <header class="page-header"><div><p class="eyebrow">WEKNORA · 把时间用在想做的事上</p><h1>专注</h1><p class="subtitle">选任务留一段时间推进，农场也会一起成长。</p></div><button class="town-link" @click="router.push({name:'knowledgeTown',params:{kbId:kb}})">去人生小镇 ↗</button></header>
  <p v-if="error" class="notice" role="alert">{{ error }} <button v-if="pending" @click="retry" :disabled="busy">确认上次操作</button><button v-else @click="refresh" :disabled="busy">重新读取</button></p>
  <div class="stats"><div><strong>{{ todayMinutes }}</strong><span>今日专注 / 分钟</span></div><div><strong>{{ completed.length }}</strong><span>专注记录<span v-if="manualCount"> · {{ manualCount }} 补记</span></span></div><div><strong>{{ totalMinutes }}</strong><span>累计专注 / 分钟</span></div><div><strong>{{ doneCount }}</strong><span>完成的任务</span></div></div>
  <section class="ledger" aria-label="专注时间账">
   <div class="ledger-head"><h2>今日 / 近 7 日</h2><button type="button" class="icon-button" @click="openManual">{{ showManual?'收起补记':'补记一段' }}</button></div>
   <div class="ledger-today"><strong>{{ ledger?.today.minutes ?? 0 }}</strong><span>今日分钟 · 目标 {{ ledger?.goalMinutes ?? 100 }}（{{ (ledger?.today.delta ?? 0) >= 0 ? '超出' : '还差' }} {{ Math.abs(ledger?.today.delta ?? 0) }}）</span></div>
   <div class="ledger-bars" v-if="ledger">
    <div v-for="d in ledger.last7" :key="d.date" class="ledger-bar" :title="d.date+' · '+d.minutes+' 分钟'">
     <div class="ledger-fill" :class="{gap:!d.count,over:d.minutes>=d.goalMinutes}" :style="{height:Math.min(100,Math.round(d.minutes/Math.max(ledger.goalMinutes,1)*100))+'%'}"></div>
     <span>{{ d.date.slice(5) }}</span><b>{{ d.minutes }}</b>
    </div>
   </div>
   <p v-if="ledger?.gapDays?.length" class="ledger-gap">近 7 日断档：{{ ledger.gapDays.join('、') }}</p>
   <p v-else class="ledger-gap muted">近 7 日每天都有记录。</p>
   <p class="ledger-week" v-if="ledger">近 7 日合计 <b>{{ ledger.weekMinutes }}</b> 分钟 · 目标 {{ ledger.weekGoalMinutes ?? 700 }}（{{ signedDelta(ledger.weekDelta ?? (ledger.weekMinutes-(ledger.weekGoalMinutes??700))) }}）· 对比上一 7 日 {{ ledger.prev7Minutes ?? 0 }}（{{ (ledger.prev7Delta ?? 0) >= 0 ? '多 ' : '少 ' }}{{ Math.abs(ledger.prev7Delta ?? 0) }}）</p>
   <ul v-if="ledger?.today.byList?.length" class="ledger-lists" aria-label="今日清单占比">
    <li v-for="row in ledger.today.byList" :key="row.listId">
     <div class="ledger-list-meta"><span>【{{ row.name }}】{{ row.minutes }} 分钟</span><b>{{ listSharePct(row.minutes) }}%</b></div>
     <div class="ledger-share" :title="row.name+' '+listSharePct(row.minutes)+'%'"><i :style="{width:listSharePct(row.minutes)+'%'}"></i></div>
    </li>
   </ul>
   <p v-else class="ledger-gap muted">今日还没有按清单可分的专注。</p>
   <form v-if="showManual" class="manual-form" @submit.prevent="submitManual">
    <label>补记分钟<input v-model.number="manualDraft.minutes" type="number" min="1" max="120" required /></label>
    <label>结束时间<input v-model="manualDraft.completedAtLocal" type="datetime-local" required /></label>
    <label>挂到任务（可选）<select v-model="manualDraft.taskId"><option value="">不关联任务</option><option v-for="task in snapshot?.tasks.filter(t=>!t.done&&!t.archived)||[]" :key="task.id" :value="task.id">{{ task.title }}</option></select></label>
    <button class="primary" :disabled="disabled">写入补记</button>
    <small>只补真做过的一段；结束时间默认现在，可改到过去 24 小时内。</small>
   </form>
  </section>
  <div class="focus-layout">
   <section class="task-panel" aria-label="任务清单">
    <nav class="lists" aria-label="清单筛选"><div class="list-group matrix-group"><button v-for="item in matrixLists" :key="item.id" :title="item.name" :class="{chosen:list===item.id}" @click="chooseList(item.id)">{{ shortName(item) }} <small>{{ listCount(item.id) }}</small></button></div><div class="status-group"><button :class="{chosen:list==='all'}" @click="chooseList('all')">全部任务</button><button :class="{chosen:list==='done'}" @click="chooseList('done')">已完成</button><button :class="{chosen:list==='archive'}" @click="chooseList('archive')">已归档</button><span v-for="item in rootLists" :key="item.id" class="list-chip" :class="{chosen:list===item.id}"><button type="button" :title="item.name" @click="chooseList(item.id)">{{ shortName(item) }} <small>{{ listCount(item.id) }}</small></button><button v-if="canDeleteList(item)&&list===item.id" type="button" class="list-delete" :aria-label="'删除清单：'+shortName(item)" :disabled="disabled" @click="deleteList(item)">×</button></span><form class="new-list" @submit.prevent="addList"><input v-model="newList" aria-label="新清单名称" placeholder="新建清单" maxlength="80" /><button :disabled="disabled||!newList.trim()">新增</button></form></div></nav>
    <div class="task-head"><h2>{{ heading }} <small>{{ tasks.length }}</small></h2><input v-model="query" type="search" aria-label="搜索任务" placeholder="搜索任务" /></div>
    <label v-if="snapshot?.tags?.length" class="tag-filter">标签 <select v-model="tag" aria-label="任务标签"><option value="">全部标签</option><option v-for="item in snapshot.tags" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
    <form class="quick-add" @submit.prevent="addTask"><input v-model="newTitle" aria-label="新任务" placeholder="下一件想做的事…" maxlength="200" /><button :disabled="disabled||!newTitle.trim()">添加任务</button></form>
    <div v-if="!snapshot" class="empty">正在读取任务…</div><div v-else-if="!tasks.length" class="empty">{{ query?'没有找到匹配的任务':list==='done'?'完成的任务会留在这里':list==='archive'?'归档的任务可以随时恢复':'把眼前的一件事写下来，再开始专注。' }}</div>
    <ul class="tasks"><li v-for="task in tasks" :key="task.id" :class="{selected:selected.includes(task.id)||activeTaskIds.includes(task.id),done:task.done,open:isOpenTask(task)}" @click="onRowClick(task,$event)"><template v-if="isOpenTask(task)"><input type="checkbox" :aria-label="'选中任务：'+task.title" :checked="selected.includes(task.id)" @click.stop @change="toggleTask(task.id)" /></template><template v-else><input type="checkbox" :aria-label="(task.done?'恢复未完成：':'选中任务：')+task.title" :checked="task.done" :disabled="disabled||task.archived" @click.stop @change="task.done?undoDone(task):undefined" /></template><div class="task-text"><button class="task-title" @click.stop="rowSelect(task)" @dblclick.stop="edit(task)">{{ task.title }}</button><p v-if="hasTaskMeta(task)"><span v-if="task.priority" class="priority">{{ ['','低优先级','中优先级','高优先级'][task.priority] }}</span><span v-if="task.due" :class="{overdue:!task.done&&task.due<day(now)}">{{ task.due }}</span><span v-if="showTaskListName(task)" :title="snapshot?.lists.find(l=>l.id===task.listId)?.name">{{ listName(task.listId) }}</span><span v-for="id in task.tagIds" :key="id" class="tag-badge">{{ snapshot?.tags?.find(t=>t.id===id)?.name||'未命名标签' }}</span></p></div><div class="row-actions" @click.stop><template v-if="isOpenTask(task)&&selected.includes(task.id)"><button v-if="!active" class="pick primary-inline" :disabled="disabled" :aria-label="startLabel()+'：'+task.title" @click="start('focus')">{{ startLabel() }}</button><span v-else class="next-hint">{{ active?'下轮已选':'' }}</span><button class="pick" :disabled="disabled" :aria-label="'完成任务：'+task.title" @click="completeTask(task)">完成</button></template><button v-if="task.archived" class="icon-button" :aria-label="'恢复任务：'+task.title" :disabled="disabled" @click="archiveTask(task)">恢复</button><div v-else class="row-menu"><button class="icon-button" :aria-label="'更多操作：'+task.title" :aria-expanded="menuFor===task.id" :disabled="disabled||activeTaskIds.includes(task.id)" @click="menuFor=menuFor===task.id?null:task.id">⋯</button><div v-if="menuFor===task.id" class="row-menu-panel" role="menu"><button role="menuitem" @click="menuFor=null;edit(task)">编辑</button><button role="menuitem" :disabled="disabled||activeTaskIds.includes(task.id)" @click="archiveTask(task)">归档</button></div></div></div></li></ul>

   </section>
   <aside class="timer-column">
    <section class="timer-panel" :class="{rest:active?.mode==='break'}" aria-label="番茄计时">
     <div class="timer-top"><span class="eyebrow">{{ timerLabel }}</span><button class="icon-button" @click="openSettings">计时设置</button></div>
     <div v-if="activeTaskTitles.length" class="focus-selection"><p>{{ activeTaskTitles.length>1?'本轮共同推进':'本轮专注' }}</p><ul><li v-for="(title,index) in activeTaskTitles" :key="index">{{ title }}</li></ul></div>
     <div v-if="selectedTasks.length" class="focus-selection"><p>{{ active?'下一轮已选':'已选' }} {{ selectedTasks.length }} 项 <button @click="selected=[]">清空</button></p><ul><li v-for="task in selectedTasks" :key="task.id">{{ task.title }} <button :aria-label="'取消专注选择：'+task.title" @click="toggleTask(task.id)">×</button></li></ul></div>
     <div class="clock-wrap"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="88" class="ring-bg"/><circle cx="100" cy="100" r="88" class="ring-progress" :stroke-dasharray="`${progress*553} 553`"/></svg><div class="clock"><strong data-testid="native-clock">{{ timerValue }}</strong><span>{{ active?.status==='paused'?'已暂停':active?.mode==='break'?'休息中':active?'专注中':'' }}</span></div></div>
     <div class="timer-actions"><template v-if="active"><button class="primary" :disabled="disabled" @click="act({type:active.status==='running'?'pause':'resume',sessionId:active.id})">{{ active.status==='running'?'暂停':active.mode==='break'?'继续休息':'继续专注' }}</button><button :disabled="disabled" @click="act({type:'cancel',sessionId:active.id})">结束本次</button></template><template v-else><button class="primary" :disabled="disabled" @click="start('focus')">{{ selectedTasks.length>1?'开始并行':'开始专注' }}</button><button :disabled="disabled" @click="start('break')">开始休息</button></template></div>
     <form v-if="showSettings" class="settings" @submit.prevent="async()=>{if(await act({type:'settings',settings:{...settings},expectedRevision:settingsRevision}))showSettings=false}"><label>专注 / 分钟<input v-model.number="settings.focusMinutes" type="number" min="1" max="120" required /></label><label>短休息 / 分钟<input v-model.number="settings.breakMinutes" type="number" min="1" max="60" required /></label><label>长休息 / 分钟<input v-model.number="settings.longBreakMinutes" type="number" min="1" max="60" required /></label><label>每几次长休息<input v-model.number="settings.longBreakEvery" type="number" min="2" max="8" required /></label><button class="primary" :disabled="disabled">保存设置</button><small>新设置从下一段计时生效。</small><button v-if="conflict" type="button" @click="loadSettings">载入最新设置</button></form>
    </section>
    <section class="farm-note"><span>🌱</span><div><h3>把专注种进农田</h3><p>在这里开始专注，农场会一起成长。</p><button @click="router.push({name:'knowledgeTown',params:{kbId:kb}})">看看我的农场 ↗</button></div></section>
   </aside>
  </div>
  <section class="history" aria-label="最近计时"><h2>最近计时</h2><p v-if="!recent.length" class="muted">完成的专注和休息会保存在这里。</p><div v-for="record in recent" :key="record.id" class="history-row"><span class="history-dot" :class="{cancelled:record.status==='cancelled',rest:record.mode==='break'}"></span><div><strong>{{ record.taskTitle }}</strong><span v-if="record.taskTitles&&record.taskTitles.length>1">{{ record.taskTitles.join(" / ") }}</span><span>{{ time(record.completedAt) }}<template v-if="record.source==='native-manual'||(record.manual&&record.source!=='focus-todo')"> · 页内补记</template><template v-else-if="record.source==='focus-todo'"> · 专注清单历史<template v-if="record.manual"> · 手工补记</template><template v-else-if="record.partial"> · 未满计划时长</template></template></span></div><b>{{ record.status==='cancelled'?'提前结束':Math.round(record.durationMs/60000)+' 分钟'+(record.mode==='focus'?'专注':'休息') }}</b></div><button v-if="allRecent.length>recent.length" class="history-more" @click="historyLimit+=20">查看更多记录（还有 {{ allRecent.length-recent.length }} 条）</button></section>
  <p class="local-note">计时和任务保存在本机。</p>
  <dialog ref="dialog" @close="editing=null"><form @submit.prevent="saveTask"><h2>编辑任务</h2><label>任务名称<input v-model="draft.title" maxlength="200" required autofocus /></label><label>备注<textarea v-model="draft.notes" maxlength="4000" rows="4" /></label><div class="edit-grid"><label>清单<select v-model="draft.listId"><option v-for="item in snapshot?.lists" :key="item.id" :value="item.id">{{ item.name }}</option></select></label><label>优先级<select v-model.number="draft.priority"><option :value="0">普通</option><option :value="1">低</option><option :value="2">中</option><option :value="3">高</option></select></label><label>计划日期<input v-model="draft.due" type="date" /></label></div><p v-if="error" role="alert">{{ error }}</p><p v-if="conflict">当前草稿未保存，仍保留在框内。<button type="button" @click="loadLatestTask">载入最新任务内容</button></p><div class="dialog-actions"><button type="button" @click="dialog?.close()">取消</button><button class="primary" :disabled="disabled">保存任务</button></div></form></dialog>
 </main>
</template>

<style scoped>
.ledger{background:#fff;border:1px solid #e2e7dc;border-radius:14px;padding:14px;margin-bottom:12px}.ledger-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.ledger-today{display:flex;align-items:baseline;gap:10px;margin-bottom:10px}.ledger-today strong{font-size:28px;color:#567e53}.ledger-today span{font-size:14px;color:#4f5f4a}.ledger-bars{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;min-height:96px;margin-bottom:8px}.ledger-bar{display:flex;flex-direction:column;align-items:center;gap:4px;height:96px;justify-content:flex-end}.ledger-fill{width:70%;min-height:4px;border-radius:6px 6px 2px 2px;background:#9bb98a}.ledger-fill.over{background:#567e53}.ledger-fill.gap{background:#e6e2d8;min-height:4px;height:4px!important}.ledger-bar span{font-size:12px;color:#6f7d68}.ledger-bar b{font-size:12px;font-weight:600;color:#4d6344}.ledger-gap{font-size:13px;color:#4f5f4a;margin:0 0 6px}.ledger-lists{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:8px 14px;font-size:13px;color:#4f5f4a}.manual-form{display:grid;grid-template-columns:110px 180px 1fr auto;gap:10px;align-items:end;border-top:1px solid #e8eee2;margin-top:10px;padding-top:10px}.manual-form label{display:flex;flex-direction:column;gap:4px;font-size:13px}.manual-form small{grid-column:1/-1;font-size:12px;color:#5f6f5a}.ledger-week{font-size:13px;color:#4f5f4a;margin:0 0 8px;line-height:1.45}.ledger-week b{color:#567e53}.ledger-lists{list-style:none;padding:0;margin:0 0 4px;display:flex;flex-direction:column;gap:8px}.ledger-list-meta{display:flex;justify-content:space-between;gap:10px;font-size:13px;color:#4f5f4a}.ledger-list-meta b{color:#567e53;font-weight:650}.ledger-share{height:8px;background:#eef2e8;border-radius:999px;overflow:hidden}.ledger-share i{display:block;height:100%;background:#9bb98a;border-radius:999px}@media(max-width:640px){.manual-form{grid-template-columns:1fr}.ledger-bars{gap:4px}}
.focus-selection{margin:8px 0 4px;padding:10px;background:#ffffff9c;border:1px solid #dfe8d5;border-radius:10px}.focus-selection p{font-size:14px;color:#4f5f4a;margin:0 0 6px;display:flex;justify-content:space-between;align-items:center;gap:8px}.focus-selection ul{padding:0;margin:0;list-style:none;max-height:180px;overflow:auto}.focus-selection li{font-size:15px;line-height:1.4;display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #e8eee2;padding:5px 0;overflow-wrap:anywhere}.focus-selection button{border:0;background:transparent;font-size:13px;padding:4px 8px;flex-shrink:0}
.list-group,.status-group{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.matrix-group{flex:1 1 260px;min-width:0}.status-group{flex:0 1 auto;justify-content:flex-end}.list-group button{max-width:100%;overflow-wrap:anywhere}.lists small{margin-left:4px;opacity:.7}.list-chip{display:inline-flex;align-items:center;gap:0;background:#f5f6f1;border-radius:9px;overflow:hidden}.list-chip.chosen{background:#e4efdb}.list-chip button{border:0;background:transparent;color:#4f5f4a;padding:7px 11px;font-size:14px;white-space:nowrap}.list-chip.chosen button{color:#42683c}.list-chip .list-delete{padding:7px 8px;font-size:15px;line-height:1;color:#7a5a4a}.list-chip .list-delete:hover{background:#f0e6df}.tag-filter{display:flex;align-items:center;gap:8px;font-size:14px;color:#4f5f4a;margin-bottom:8px}.tag-filter select{font-size:13px;padding:6px 9px}.tag-badge{background:#eef4e5;color:#75915f;border-radius:4px;padding:1px 5px}.history-more{font-size:14px;width:100%;margin-top:8px;padding:8px 12px;min-height:36px}.timer-column{position:sticky;top:18px}.focus-page{color:#263e35;background:#f7f8f3;min-height:100%;padding:20px clamp(16px,2.6vw,36px);font-family:inherit;box-sizing:border-box;overflow:auto}.page-header{display:flex;justify-content:space-between;gap:16px;align-items:center;margin-bottom:12px}.eyebrow{font-size:14px;letter-spacing:1.2px;color:#4f5f4a;margin:0 0 4px}h1{font-size:28px;margin:0 0 4px;letter-spacing:1.5px}.subtitle{color:#4f5f4a;margin:0;font-size:14px;line-height:1.45}button,input,textarea,select{font:inherit;color:inherit;box-sizing:border-box}button{cursor:pointer;background:#fff;border:1px solid #dfe6dd;border-radius:9px;padding:8px 13px;transition:background .15s}button:hover{background:#edf3e9}button:disabled{cursor:default;opacity:.45}button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #90b491;outline-offset:2px}input,textarea,select{border:1px solid #dfe6dd;border-radius:8px;padding:10px;background:#fff;min-width:0}.town-link{border-color:#b8cfb6;background:#edf4e7;color:#53704c}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}.stats>div{display:flex;flex-direction:column;gap:4px;background:#fff;border:1px solid #e4e9e0;border-radius:12px;padding:10px 14px}.stats strong{font-size:21px;color:#567e53;font-weight:650}.stats span{font-size:14px;color:#4f5f4a;line-height:1.35}.focus-layout{display:grid;grid-template-columns:minmax(360px,1.7fr) minmax(280px,0.85fr);gap:16px;align-items:start}.task-panel,.timer-panel,.history{background:#fff;border:1px solid #e2e7dc;border-radius:14px;padding:14px}.lists{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;overflow:visible;margin-bottom:10px;padding-bottom:2px}.lists > .list-group > button,.lists > .status-group > button{font-size:14px;border:0;background:#f5f6f1;color:#4f5f4a;padding:7px 11px;white-space:nowrap;flex-shrink:0}.lists > .status-group > button.chosen{background:#e4efdb;color:#42683c}.lists .list-chip button{background:transparent}.task-head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:8px}h2{font-size:17px;margin:0;font-weight:650}h2 small{font-size:12px;color:#6f7d68;margin-left:7px}.task-head input{width:145px;font-size:12px;background:#fafbf8}.quick-add{display:flex;gap:8px;margin-bottom:4px}.new-list{display:inline-flex;gap:4px;align-items:center;margin:0;padding:0;border:0;flex:0 0 auto}.quick-add input{flex:1;background:#fbfcf8;min-height:36px;font-size:15px;padding:8px 10px}.quick-add button{background:#567e53;color:#fff;border:0;font-size:13px;min-height:36px;padding:8px 12px}.empty{padding:24px 12px;text-align:center;color:#4f5f4a;font-size:15px}.tasks{list-style:none;padding:0;margin:8px 0 16px}.tasks li{display:flex;align-items:center;gap:9px;padding:10px 4px;border-bottom:1px solid #f0f2eb}.tasks li.selected{background:#f5f9ef;border-radius:10px;padding-left:8px}.tasks input[type=checkbox]{width:18px;height:18px;accent-color:#567e53;flex-shrink:0}.task-text{flex:1;min-width:0}.task-title{text-align:left;border:0;background:transparent;padding:0;font-size:18px;line-height:1.35;overflow-wrap:anywhere;cursor:pointer}.task-text p{display:flex;gap:8px;font-size:14px;color:#4f5f4a;margin:3px 0 0;flex-wrap:wrap}.done .task-title{text-decoration:line-through;color:#6f7d68}.priority,.overdue{color:#b8864f}.pick{font-size:14px;min-height:32px;padding:6px 10px;line-height:1.2}.tasks li.open{cursor:pointer}.row-actions{display:flex;align-items:center;gap:6px;flex-shrink:0}.primary-inline{background:#567e53;color:#fff;border-color:#567e53}.primary-inline:hover{background:#486d47}.next-hint{font-size:12px;color:#5f6f5a;padding:0 4px}.row-menu{position:relative}.row-menu-panel{position:absolute;right:0;top:100%;z-index:5;background:#fff;border:1px solid #dfe6dd;border-radius:8px;padding:4px;box-shadow:0 8px 24px #263e3520;min-width:88px}.row-menu-panel button{display:block;width:100%;text-align:left;border:0;background:transparent;font-size:12px;padding:8px 10px;border-radius:6px}.row-menu-panel button:hover{background:#edf3e9}.icon-button{font-size:13px;color:#5f6f5a;background:transparent;border:0;padding:4px 6px}.row-menu .icon-button{min-width:32px;min-height:32px;font-size:16px;color:#5f6f5a;padding:4px 8px;display:inline-flex;align-items:center;justify-content:center;line-height:1}.new-list input{width:108px;font-size:13px;padding:6px 8px;border:1px solid #dfe6dd;background:#fbfcf8;border-radius:8px;min-height:32px}.new-list button{font-size:13px;padding:6px 10px;min-height:32px;background:#edf3e9;border-color:#d5e0d1}.timer-column{display:flex;flex-direction:column;gap:10px}.timer-panel{background:#f3f7ec;padding:16px 14px 14px}.timer-panel.rest{background:#eff6f7}.timer-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.timer-top .eyebrow{margin:0}.clock-wrap{position:relative;width:168px;max-width:100%;aspect-ratio:1;margin:8px auto 10px}.clock-wrap svg{width:100%;height:100%;transform:rotate(-90deg)}circle{fill:none;stroke-width:3.5}.ring-bg{stroke:#e0e8d7}.ring-progress{stroke:#759863;stroke-linecap:round;transition:stroke-dasharray .25s linear}.clock{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:4px}.clock strong{font-size:42px;letter-spacing:1px;font-weight:500;font-variant-numeric:tabular-nums}.clock span{font-size:14px;color:#4f5f4a;padding:0 22px;text-align:center;line-height:1.35;max-width:100%;box-sizing:border-box}.timer-actions{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:4px}.timer-actions button{font-size:14px;padding:8px 14px;min-height:36px;line-height:1.2}.primary{background:#567e53;color:#fff;border-color:#567e53}.primary:hover{background:#486d47}.farm-note{display:flex;gap:10px;align-items:flex-start;background:#f0ebd9;border-radius:12px;padding:10px 12px}.farm-note>span{font-size:22px;line-height:1.2;flex-shrink:0}.farm-note h3{font-size:16px;margin:0 0 4px;font-weight:650;color:#4d6344}.farm-note p{font-size:14px;line-height:1.5;color:#4f5f4a;margin:0 0 6px}.farm-note button{font-size:14px;background:transparent;border:0;padding:0;color:#4d6344;font-weight:500}.history{margin-top:12px;padding:14px}.history h2{font-size:18px;margin-bottom:8px}.muted{color:#4f5f4a;font-size:14px}.history-row{display:flex;align-items:flex-start;gap:10px;border-top:1px solid #f1f3eb;padding:8px 0}.history-dot{width:8px;height:8px;border-radius:50%;background:#80a672;flex-shrink:0;margin-top:7px}.history-dot.cancelled{background:#c4bbae}.history-dot.rest{background:#89abb4}.history-row>div{flex:1;min-width:0}.history-row strong{display:block;font-size:16px;line-height:1.35;font-weight:600;overflow-wrap:anywhere}.history-row span:not(.history-dot){display:block;font-size:14px;color:#4f5f4a;margin-top:2px;line-height:1.4}.history-row b{font-size:14px;color:#4d6344;font-weight:550;white-space:nowrap;margin-left:8px;padding-top:2px}.local-note{font-size:14px;color:#4f5f4a;line-height:1.55;margin:12px 0 0}.notice{background:#fff3df;border:1px solid #e7d5af;border-radius:8px;padding:10px;font-size:13px}.settings{display:grid;grid-template-columns:1fr 1fr;gap:10px;border-top:1px solid #dce5d0;margin-top:12px;padding-top:12px}.settings label{display:flex;flex-direction:column;gap:4px;font-size:13px}.settings input{width:100%;padding:7px}.settings small{font-size:12px;color:#5f6f5a;align-self:center}dialog{width:min(520px,calc(100vw - 30px));border:1px solid #d8e2d0;border-radius:16px;padding:24px;color:#263e35;box-shadow:0 20px 90px #263e3530}dialog::backdrop{background:#24342f70}dialog h2{margin-bottom:20px}dialog label{display:flex;flex-direction:column;gap:7px;font-size:12px;margin:12px 0}dialog textarea{resize:vertical}dialog .edit-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.dialog-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}@media(max-width:1050px){.focus-layout{grid-template-columns:1fr}.timer-column{display:grid;grid-template-columns:1fr 1fr;align-items:start}.clock-wrap{width:160px}.stats{gap:8px}.stats>div{padding:10px 12px}}@media(max-width:640px){.page-header{align-items:start}.subtitle{line-height:1.7}.stats{grid-template-columns:1fr 1fr}.timer-column{display:flex}.task-panel,.timer-panel,.history{padding:14px}.task-head input{width:115px}.task-panel li{flex-wrap:wrap}.task-text{flex-basis:65%}.quick-add button{padding:8px}.task-title{font-size:17px}.page-header .town-link{font-size:13px;white-space:nowrap}.focus-page{padding:16px 12px}.task-head{gap:8px}}
</style>
