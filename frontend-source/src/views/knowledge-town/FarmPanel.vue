<script setup lang="ts">
import { ref } from 'vue'
import { CROPS, cropInfo, cropStage, type CropId, type FarmSnapshot, type FarmAction } from './farm-model'
defineProps<{snapshot:FarmSnapshot|null;busy:boolean;error:string;pending:boolean}>()
const emit=defineEmits<{act:[action:Omit<FarmAction,'requestId'>];refresh:[];retry:[]}>()
const seed=ref<CropId>('carrot')
const minutes=(s:number)=>Math.floor(s/60)
</script>
<template>
  <div class="farm-panel">
    <div class="farm-banner"><span>🌱</span><div><b>把专注种成收获</b><p>完成一段专注，田里的作物一起长大。</p></div></div>
    <div class="focus-status"><i :class="{connected:snapshot?.focus.connected}"></i><span>{{ snapshot?.focus.connected?'专注计时已连接':'等待专注计时连接' }}</span><button :disabled="busy" @click="emit('refresh')">{{ busy?'同步中…':'刷新专注' }}</button></div>
    <p v-if="error||snapshot?.focus.error" class="farm-error" role="status">{{ error||snapshot?.focus.error }}</p>
    <div v-if="pending" class="farm-pending">上次操作等待确认。<button :disabled="busy" @click="emit('retry')">确认上次操作</button></div>
    <template v-if="snapshot">
      <div class="farm-wallet"><b>🪙 {{ snapshot.farm.coins }} <small>小镇金币</small></b><span>累计专注 {{ minutes(snapshot.farm.totalFocusSeconds) }} 分钟</span></div>
      <div class="seed-picker"><label for="town-seed">要种什么</label><select id="town-seed" v-model="seed"><option v-for="c in CROPS" :key="c.id" :value="c.id">{{ c.icon }} {{ c.name }} · 剩 {{ snapshot.farm.seeds[c.id] }} 粒</option></select></div>
      <div class="farm-plots">
        <button v-for="(plot,i) in snapshot.farm.plots" :key="i" class="farm-plot" :class="{mature:cropStage(plot)===3,empty:!plot.crop}" :disabled="busy||pending||(!plot.crop?snapshot.farm.seeds[seed]<1:cropStage(plot)<3)" @click="emit('act',plot.crop?{type:'harvest',plot:i}:{type:'plant',plot:i,crop:seed})" :aria-label="plot.crop?`田格${i+1} ${cropInfo(plot.crop).name} ${cropStage(plot)===3?'收获':'生长中'}`:`田格${i+1} 种下${cropInfo(seed).name}`">
          <small>田格 {{ i+1 }}</small><span class="crop-icon">{{ plot.crop?cropStage(plot)===0?'🌱':cropInfo(plot.crop).icon:'＋' }}</span><b>{{ plot.crop?cropInfo(plot.crop).name:'空田 · 播种' }}</b>
          <template v-if="plot.crop"><div class="crop-meter"><i :style="{width:`${plot.seconds/(cropInfo(plot.crop).minutes*60)*100}%`}"></i></div><span class="crop-time">{{ cropStage(plot)===3?'成熟了 · 点击收获':`${minutes(plot.seconds)} / ${cropInfo(plot.crop).minutes} 分钟` }}</span></template><span v-else class="crop-time">使用一粒种子</span>
        </button>
      </div>
      <h3>种子小铺与收获仓库</h3>
      <div v-for="c in CROPS" :key="c.id" class="crop-shop"><span class="shop-icon">{{ c.icon }}</span><div><b>{{ c.name }}</b><small>{{ c.minutes }} 分钟成熟 · 收获 {{ snapshot.farm.produce[c.id] }} 份</small></div><div class="shop-actions"><button :disabled="busy||pending||snapshot.farm.coins<c.seedPrice" @click="emit('act',{type:'buy',crop:c.id})">种子 {{ c.seedPrice }} 金</button><button :disabled="busy||pending||!snapshot.farm.produce[c.id]" @click="emit('act',{type:'sell',crop:c.id})">出售 {{ c.sellPrice }} 金/份</button></div></div>
      <p class="farm-footnote">完整完成的计时专注才增加成长，暂停、提前结束和休息都不计入。关闭小镇期间完成的专注，下次打开会补上；重复刷新不会重复奖励。</p>
    </template>
    <p v-else class="farm-footnote">正在准备六块田、种子和起始金币…</p>
  </div>
</template>
<style scoped>
.farm-panel{min-height:0;overflow:auto;font-size:12px;padding-right:2px}.farm-banner{display:flex;gap:12px;background:#ebefd8;padding:13px;border-radius:10px}.farm-banner>span{font-size:28px}.farm-banner b{font-size:14px}.farm-banner p{margin:5px 0 0;font-size:11px;color:#839074;line-height:1.7}.focus-status{display:flex;gap:7px;align-items:center;font-size:10px;margin:15px 0}.focus-status i{width:6px;height:6px;background:#c3b89e;border-radius:50%}.focus-status i.connected{background:#77a26a}.focus-status button{margin-left:auto}.farm-panel button{font:inherit;color:#59674e;background:#fff9e9;border:1px solid #d9d4b9;border-radius:6px;padding:5px 7px;cursor:pointer}.farm-panel button:disabled{cursor:default;opacity:.6}.farm-error,.farm-pending{background:#f5e9cc;padding:9px;border-radius:7px;line-height:1.7;font-size:11px}.farm-wallet{display:flex;align-items:center;justify-content:space-between;margin:12px 0 15px;gap:10px}.farm-wallet b{font-size:20px;color:#a98235}.farm-wallet small{font-size:10px;font-weight:400}.farm-wallet>span{font-size:10px;color:#8d987f}.seed-picker{display:flex;align-items:center;gap:12px;font-size:11px;margin:10px 0}.seed-picker select{background:#fff9e9;border:1px solid #d9d4b9;border-radius:6px;padding:7px;color:#59674e;flex:1;min-width:0}.farm-plots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.farm-plot{display:flex;flex-direction:column;align-items:center;padding:9px 4px!important;min-height:130px;background:#efe4c7!important;border:2px solid #d3ba89!important;opacity:1!important}.farm-plot.mature{background:#eff0cc!important;border-color:#91a36e!important;box-shadow:0 2px 0 #c2cb94}.farm-plot.empty{border-style:dashed!important;background:#f4efdd!important}.farm-plot>small{font-size:8px;color:#a79572}.crop-icon{font-size:28px;height:39px;display:grid;place-items:center}.farm-plot>b{font-size:10px}.crop-time{font-size:8px;color:#8f8c6a;margin-top:6px}.crop-meter{height:4px;background:#d9cdab;width:85%;border-radius:4px;margin-top:8px;overflow:hidden}.crop-meter i{height:100%;display:block;background:#81a666;transition:width .5s}.farm-panel h3{font-size:12px;margin:20px 0 9px}.crop-shop{display:flex;align-items:center;gap:9px;border-top:1px solid #e9e1ca;padding:10px 0}.shop-icon{font-size:22px}.crop-shop b{font-size:11px}.crop-shop small{display:block;font-size:8px;color:#9a9e88;margin-top:4px}.shop-actions{margin-left:auto;display:flex;flex-direction:column;gap:4px;white-space:nowrap}.shop-actions button{font-size:9px}.farm-footnote{font-size:9px;line-height:1.8;color:#9d9c84;margin-top:16px}
</style>
