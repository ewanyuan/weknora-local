<script setup lang="ts">
import {ref,onMounted,onUnmounted} from 'vue'
import {media,type Message} from './plaza-api'
const props=defineProps<{kb:string;message:Message}>()
const host=ref<HTMLElement>(),src=ref(''),error=ref(''),large=ref(false)
let observer:IntersectionObserver|undefined,dead=false
async function load(){
 if(src.value||!props.message.image_path)return
 error.value=''
 try{const blob=await media(props.kb,props.message.image_path);if(!dead)src.value=URL.createObjectURL(blob)}catch{error.value='图片暂未打开，点此重试'}
}
async function download(){
 try{const name=props.message.image_source_path||props.message.image_path!;const blob=await media(props.kb,name),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}catch{error.value='原件暂未下载，请重试'}
}
onMounted(()=>{observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){void load();observer?.disconnect()}},{rootMargin:'200px'});if(host.value)observer.observe(host.value)})
onUnmounted(()=>{dead=true;observer?.disconnect();if(src.value)URL.revokeObjectURL(src.value)})
</script>
<template>
 <figure ref="host" class="plaza-picture">
  <button v-if="error" class="retry" @click="load">{{error}}</button>
  <button v-else class="image-button" @click="large=true" :disabled="!src" aria-label="放大查看原文图片"><img v-if="src" :src="src" alt="群聊原文图片" loading="lazy" /><span v-else>图片加载中…</span></button>
  <figcaption>{{message.context?'讨论附近图片，相关性未确认':'原文图片'}}<span v-if="message.image_quality==='thumbnail'"> · 仅有缩略图，小字可能看不清</span><span v-else> · {{message.image_width}} × {{message.image_height}}</span><span v-if="message.image_first_frame_only"> · 首帧</span></figcaption>
  <Teleport to="body"><div v-if="large" class="picture-overlay" role="dialog" aria-modal="true" aria-label="原文图片" @click.self="large=false" @keydown.esc="large=false"><div class="picture-toolbar"><span>{{message.image_quality==='thumbnail'?'本机只有缩略图，放大无法恢复细节':'按本机文件尺寸查看'}}</span><button @click="download">下载原件</button><button autofocus @click="large=false" aria-label="关闭图片">关闭</button></div><img :src="src" alt="群聊原文图片放大查看" /></div></Teleport>
 </figure>
</template>
<style scoped>
.plaza-picture{margin:12px 0;max-width:100%;min-width:0}.image-button{display:block;padding:0;border:0;background:#f2f3ed;cursor:zoom-in;max-width:100%;min-height:55px}.image-button img{display:block;max-width:100%;max-height:340px;object-fit:contain}.image-button span{font-size:13px;color:#7d8477;padding:15px}.plaza-picture figcaption{font-size:12px;color:#748071;margin:6px 0}.picture-overlay{position:fixed;inset:0;z-index:10000;background:#19261eee;overflow:auto;padding:70px 20px 25px;text-align:center}.picture-overlay>img{max-width:none;min-width:0;display:inline-block;height:auto}.picture-toolbar{position:fixed;inset:0 0 auto;background:#26382df5;display:flex;align-items:center;justify-content:flex-end;gap:12px;padding:14px 24px;color:#fff;font-size:13px}.picture-toolbar span{margin-right:auto}.picture-toolbar button,.retry{padding:8px 12px;border:1px solid #aab6a6;border-radius:8px;cursor:pointer}
</style>
