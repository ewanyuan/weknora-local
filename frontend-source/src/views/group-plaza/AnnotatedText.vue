<script setup lang="ts">
import {computed,ref} from 'vue'
import type {Highlight,Passage} from './plaza-api'
const props=defineProps<{text:string;target:string;cardId?:string;highlights:Highlight[]}>()
const emit=defineEmits<{select:[passage:Passage];open:[highlight:Highlight,x:number,y:number]}>()
const root=ref<HTMLElement>()
const relevant=computed(()=>props.highlights.filter(h=>h.target===props.target&&!h.archived&&props.text.slice(h.start,h.end)===h.quote))
const parts=computed(()=>{
 const bounds=[...new Set([0,props.text.length,...relevant.value.flatMap(h=>[h.start,h.end])])].sort((a,b)=>a-b)
 return bounds.slice(0,-1).map((start,i)=>({start,text:props.text.slice(start,bounds[i+1]),highlight:relevant.value.filter(h=>h.start<=start&&h.end>=bounds[i+1]).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0]}))
})
function select(){
 const selection=window.getSelection(),el=root.value
 if(!el||!selection||selection.isCollapsed||selection.rangeCount!==1)return
 const range=selection.getRangeAt(0)
 if(!el.contains(range.startContainer)||!el.contains(range.endContainer))return
 const before=range.cloneRange();before.selectNodeContents(el);before.setEnd(range.startContainer,range.startOffset)
 const start=before.toString().length,end=start+range.toString().length,quote=props.text.slice(start,end)
 if(!quote.trim())return
 const rect=range.getBoundingClientRect()
 emit('select',{target:props.target,start,end,quote,cardId:props.cardId||'',x:rect.left+rect.width/2,y:rect.bottom})
}
function open(h:Highlight,event:MouseEvent|KeyboardEvent){
 if(window.getSelection()?.toString())return
 const rect=(event.currentTarget as HTMLElement).getBoundingClientRect();emit('open',h,rect.left+rect.width/2,rect.bottom)
}
</script>
<template>
<div ref="root" class="annotated-text" :data-passage="target" @mouseup="select" @touchend="select" @keyup.shift="select"><template v-for="part in parts" :key="part.start"><mark v-if="part.highlight" :class="part.highlight.color" :data-highlight="part.highlight.id" :title="part.highlight.note||'点击查看划线'" role="button" tabindex="0" @click="open(part.highlight,$event)" @keydown.enter.prevent="open(part.highlight,$event)">{{part.text}}</mark><span v-else>{{part.text}}</span></template></div>
</template>
<style scoped>
.annotated-text{white-space:pre-wrap;overflow-wrap:anywhere;margin:1em 0;user-select:text;-webkit-user-select:text;cursor:text}.annotated-text::selection,.annotated-text :deep(::selection){background:#bad7f0}mark{color:inherit;padding:2px 0;border-radius:2px;cursor:pointer;box-decoration-break:clone;-webkit-box-decoration-break:clone}mark.yellow{background:#fff0a5}mark.green{background:#d7edbc}mark.blue{background:#cce5fc}mark.pink{background:#fad8e3}mark:hover{box-shadow:0 2px 0 #a5976b}mark:focus-visible{outline:2px solid #486e51;outline-offset:2px}.revisited{animation:revisit 1.5s ease}@keyframes revisit{0%,40%{outline:3px solid #bba04c;background:#fff9db}100%{outline-color:transparent}}
</style>
