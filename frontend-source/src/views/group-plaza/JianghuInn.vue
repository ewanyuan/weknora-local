<script setup lang="ts">
import {ref,computed,onMounted,watch} from 'vue'
import * as api from './plaza-api'
const props=defineProps<{kb:string}>()
const emit=defineEmits<{(e:'open-card',id:string):void}>()
const sections=[
 {name:'限时机缘',hint:'过时不候的好事，先看这里'},
 {name:'银两与名号',hint:'额度、付款、账号与封号风险'},
 {name:'新兵器谱',hint:'群友亲手试过的工具和版本'},
 {name:'擂台比武',hint:'一手对比，谁快谁好谁便宜'},
 {name:'独门秘籍',hint:'能照着做的整套做法'},
 {name:'藏宝阁',hint:'群友亮出来的成品与开源项目'}]
const dateKey='weknora:plaza:jianghu:date'
const dates=ref<api.JianghuDate[]>([]),date=ref(sessionStorage.getItem(dateKey)||''),day=ref<api.JianghuDay>(),busy=ref(false),failure=ref(''),notice=ref(''),saving=ref(''),showIgnored=ref(false)
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date())
const position=computed(()=>dates.value.findIndex(d=>d.date===date.value))
const visible=computed(()=>(day.value?.cards||[]).filter(c=>showIgnored.value||c.disposition!=='ignore'))
const ignoredCount=computed(()=>(day.value?.cards||[]).filter(c=>c.disposition==='ignore').length)
const grouped=computed(()=>sections.map(s=>({...s,cards:visible.value.filter(c=>c.category===s.name)})).filter(s=>s.cards.length))
const grades=computed(()=>{const counts:Record<string,number>={};for(const c of day.value?.cards||[])counts[c.grade]=(counts[c.grade]||0)+1;return counts})
const urlPattern=/(https?:\/\/[^\s，。；、）)」』<>"']+)/g
function pieces(text:string){return (text||'').split(urlPattern).filter(Boolean).map(t=>({text:t,link:/^https?:\/\//.test(t)}))}
const verdictText=(c:api.JianghuCard)=>c.stuck?c.verdict.replace(/\s*卡在[：:].*$/,''):c.verdict
const expired=(c:api.JianghuCard)=>!!c.deadline&&(c.date<today||c.deadline.includes('已过期'))
const label=(d:string)=>d.slice(5).replace('-','月')+'日'
async function loadDates(){dates.value=(await api.jianghuDates(props.kb)).dates.filter(d=>!d.error)}
async function open(next:string){
 busy.value=true;failure.value='';notice.value=''
 try{day.value=await api.jianghuDay(props.kb,next);date.value=day.value.date;sessionStorage.setItem(dateKey,date.value)}catch(e){failure.value=(e as Error).message||'这一天的江湖客栈暂未打开，请重试'}finally{busy.value=false}
}
async function start(){
 busy.value=true;failure.value=''
 try{await loadDates();if(dates.value.length)await open(date.value&&dates.value.some(d=>d.date===date.value)?date.value:dates.value[0].date);else day.value=undefined}catch(e){failure.value=(e as Error).message||'江湖客栈暂未打开，请重试'}finally{busy.value=false}
}
function step(delta:number){const target=dates.value[position.value+delta];if(target)void open(target.date)}
async function feedback(c:api.JianghuCard,change:{disposition?:string;read?:boolean}){
 if(saving.value)return
 saving.value=c.id;failure.value='';notice.value=''
 try{
  const saved=await api.jianghuFeedback(props.kb,c.id,{requestId:crypto.randomUUID(),revision:c.revision||0,disposition:change.disposition??c.disposition??'',read:change.read??!!c.read,note:c.note||'',tags:c.tags||[]})
  if(day.value)day.value={...day.value,cards:day.value.cards.map(row=>row.id===c.id?{...row,...saved}:row)}
  notice.value='已记在本机（不写知识库）'
 }catch(e){failure.value=(e as Error).message||'这次没记上，请再点一次'}finally{saving.value=''}
}
const toggle=(c:api.JianghuCard,value:string)=>feedback(c,{disposition:c.disposition===value?'':value})
watch(()=>props.kb,()=>void start())
onMounted(()=>void start())
defineExpose({refresh:start})
</script>
<template>
<section class="inn">
 <header class="inn-sign">
  <div><p class="inn-eyebrow">一日一册 · 掌柜手记</p><h2>江湖客栈<span v-if="date"> · {{date}}</span></h2>
   <p v-if="day" class="inn-tally">今日 {{day.cards.length}} 条<span v-for="(n,g) in grades" :key="g"> · {{g}} {{n}}</span></p></div>
  <div class="inn-dates" v-if="dates.length">
   <button :disabled="busy||position<=0" @click="step(-1)" title="更新的一天">‹ 后一天</button>
   <select :value="date" @change="open(($event.target as HTMLSelectElement).value)" aria-label="选择日期"><option v-for="d in dates" :key="d.date" :value="d.date">{{label(d.date)}} · {{d.cards}} 条</option></select>
   <button :disabled="busy||position<0||position>=dates.length-1" @click="step(1)" title="更早的一天">前一天 ›</button>
  </div>
 </header>
 <p v-if="failure" class="inn-error" role="alert">{{failure}}</p><p v-if="notice" class="inn-saved" role="status">{{notice}}</p>
 <details v-if="day?.data_range_note" class="inn-range"><summary>本日数据范围</summary><p>{{day.data_range_note}}</p></details>
 <p v-if="busy" class="inn-empty">掌柜正在翻账本…</p>
 <p v-else-if="!dates.length&&!failure" class="inn-empty">客栈还没开张：暂时没有整理好的日子。</p>
 <template v-else-if="day">
  <section v-for="s in grouped" :key="s.name" class="inn-section">
   <h3><span class="inn-seal">{{s.name}}</span><small>{{s.hint}} · {{s.cards.length}} 条</small></h3>
   <article v-for="c in s.cards" :key="c.id" class="inn-card" :class="{pending:c.grade==='下回分解',rumor:c.grade==='江湖传言',done:c.read,ignored:c.disposition==='ignore'}">
    <div class="inn-meta"><span class="grade" :class="'g-'+c.grade">{{c.grade}}</span><span v-if="c.disposition==='useful'" class="state">有用</span><span v-if="c.disposition==='follow'" class="state">继续关注</span><span v-if="c.read" class="state">已读</span><span v-if="c.disposition==='ignore'" class="state">已忽略</span></div>
    <h4><span class="bracket">【{{c.category}}·{{c.grade}}】</span>{{c.title}}</h4>
    <p v-if="c.deadline" class="deadline" :class="{expired:expired(c)}"><b>过时不候</b><span v-if="expired(c)" class="flag">已过期</span><span v-else class="flag live">留意时限</span><span><template v-for="(p,i) in pieces(c.deadline)" :key="i"><a v-if="p.link" :href="p.text" target="_blank" rel="noopener noreferrer">{{p.text}}</a><template v-else>{{p.text}}</template></template></span></p>
    <p class="story"><b>江湖见闻</b><template v-for="(p,i) in pieces(c.story)" :key="i"><a v-if="p.link" :href="p.text" target="_blank" rel="noopener noreferrer">{{p.text}}</a><template v-else>{{p.text}}</template></template></p>
    <p class="verdict"><b>掌柜断语</b><template v-for="(p,i) in pieces(verdictText(c))" :key="i"><a v-if="p.link" :href="p.text" target="_blank" rel="noopener noreferrer">{{p.text}}</a><template v-else>{{p.text}}</template></template></p>
    <p v-if="c.stuck" class="stuck"><b>下回分解 · 卡在</b>{{c.stuck}}</p>
    <div v-if="c.links.length" class="map"><b>寻宝图</b><a v-for="l in c.links" :key="l" :href="l" target="_blank" rel="noopener noreferrer">{{l}}</a></div>
    <p v-if="c.sect" class="small"><b>门派</b>{{c.sect}}</p>
    <p class="small source"><b>消息来源</b>{{c.source}}</p>
    <p v-if="c.old_cards.some(o=>o.id)" class="small old"><b>广场旧卡</b><button v-for="o in c.old_cards.filter(o=>o.id)" :key="o.prefix" type="button" @click="emit('open-card',o.id!)">{{o.prefix}} {{o.title}}</button></p>
    <div class="inn-actions"><button :class="{marked:c.disposition==='useful'}" :disabled="!!saving" @click="toggle(c,'useful')">有用</button><button :class="{marked:c.disposition==='follow'}" :disabled="!!saving" @click="toggle(c,'follow')">继续关注</button><button :class="{marked:c.read}" :disabled="!!saving" @click="feedback(c,{read:!c.read})">{{c.read?'设为未读':'读过了'}}</button><button :disabled="!!saving" @click="toggle(c,'ignore')">{{c.disposition==='ignore'?'恢复':'忽略'}}</button></div>
   </article>
  </section>
  <p v-if="ignoredCount" class="inn-more"><label><input type="checkbox" v-model="showIgnored" /> 显示已忽略的 {{ignoredCount}} 条</label></p>
  <p v-if="!grouped.length" class="inn-empty">这一天的卡都忽略了。</p>
 </template>
</section>
</template>
<style scoped>
.inn{color:#33291c}.inn-sign{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;padding:18px 22px;border-radius:12px;background:linear-gradient(135deg,#3b2a1a,#5a3e24);color:#f6e9cf;margin-bottom:14px;box-shadow:inset 0 0 0 2px #8a6a3f}
.inn-eyebrow{margin:0 0 4px;font-size:12px;color:#d8c39a;letter-spacing:2px}.inn-sign h2{margin:0;font-size:24px;font-family:'STKaiti','KaiTi','Kaiti SC',serif;letter-spacing:2px}.inn-tally{margin:6px 0 0;font-size:12px;color:#e6d4ae}
.inn-dates{display:flex;gap:6px;align-items:center}.inn-dates button,.inn-dates select{background:#f6e9cf;color:#4a3420;border:1px solid #c8a46b;border-radius:7px;padding:6px 10px;font-size:13px}.inn-dates button:hover:not(:disabled){background:#fff3dc}
.inn-range{font-size:12px;color:#7a6a52;margin:0 0 10px}.inn-range summary{cursor:pointer}.inn-range p{margin:6px 0;line-height:1.7}
.inn-error{background:#fff0e9;color:#9a5535;border-radius:8px;padding:12px}.inn-saved{color:#4f6b3f;font-size:13px}.inn-empty{text-align:center;padding:50px 10px;color:#8f7f66}
.inn-section{margin:22px 0 8px}.inn-section h3{display:flex;align-items:center;gap:12px;margin:0 0 6px;font-size:17px}.inn-seal{display:inline-block;padding:3px 12px;border:2px solid #a8322b;color:#a8322b;border-radius:4px;font-family:'STKaiti','KaiTi','Kaiti SC',serif;font-size:18px;letter-spacing:2px;background:#fff8f0}.inn-section h3 small{font-size:12px;color:#8a7a62;font-weight:400}
.inn-card{background:#fffdf7;border:1px solid #e7dcc6;border-left:4px solid #8a6a3f;border-radius:10px;padding:16px 20px;margin:12px 0;line-height:1.8;font-size:14px}.inn-card.rumor{border-left-color:#c79a3a}.inn-card.pending{border:1px dashed #8d6aa8;border-left:4px dashed #8d6aa8;background:#fbf8fd}.inn-card.done{opacity:.72}.inn-card.ignored{opacity:.5}
.inn-meta{display:flex;gap:8px;flex-wrap:wrap;font-size:12px;margin-bottom:2px}.grade{padding:1px 8px;border-radius:10px;font-weight:600}.g-同僚亲测{background:#e3efdc;color:#3c6431}.g-江湖传言{background:#fbefd5;color:#8a5f12}.g-下回分解{background:#efe5f6;color:#6b4790}.state{color:#7a6a52;background:#f3ecdf;padding:1px 8px;border-radius:10px}
.inn-card h4{margin:4px 0 10px;font-size:17px;line-height:1.55;color:#2e2216}.bracket{color:#a8322b;margin-right:2px}
.inn-card p{margin:6px 0}.inn-card b{display:inline-block;margin-right:8px;color:#6b4f2c;font-size:13px}.inn-card a{color:#2f6690;overflow-wrap:anywhere}
.deadline{background:#fff4d6;border:1px solid #efd08a;border-radius:7px;padding:8px 12px}.deadline.expired{background:#f4f1ec;border-color:#d9d0c2;color:#7c7366}.flag{display:inline-block;font-size:12px;padding:0 7px;border-radius:9px;background:#9b8f7e;color:#fff;margin-right:8px}.flag.live{background:#c0392b}
.verdict{background:#f7f0e2;border-radius:7px;padding:8px 12px}.stuck{background:#efe5f6;color:#5b3d7a;border-radius:7px;padding:6px 12px}.stuck b{color:#6b4790}
.map{display:flex;flex-direction:column;gap:2px;margin:6px 0}.small{font-size:12px;color:#8a7a62}.small b{font-size:12px;color:#8a7a62}.old button{border:1px solid #e1d5bd;background:#fffaf0;border-radius:6px;padding:2px 8px;margin:2px 6px 2px 0;font-size:12px;color:#6b4f2c;cursor:pointer}
.inn-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.inn-actions button{font-size:12px;border:1px solid #dccfb5;background:#fff;border-radius:8px;padding:6px 12px;color:#5a4428;cursor:pointer}.inn-actions button:hover:not(:disabled){background:#f7efe0}.inn-actions .marked{background:#efe2c4;border-color:#c8a46b}.inn-actions button:disabled{opacity:.5;cursor:default}
.inn-more{font-size:12px;color:#8a7a62;text-align:center}
@media(max-width:650px){.inn-sign{padding:14px}.inn-card{padding:14px}.inn-dates{flex-wrap:wrap}}
</style>
