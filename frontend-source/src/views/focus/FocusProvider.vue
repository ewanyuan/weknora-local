<script setup lang="ts">
import {computed,provide,ref,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {useAuthStore} from '@/stores/auth'
import {storageKey} from '../knowledge-town/town-model'
import {useNativeFocus} from './use-native-focus'
import {focusContextKey} from './focus-context'
const auth=useAuthStore(),route=useRoute(),router=useRouter()
const selectedKB=ref('ddeb2794-5fe1-449f-a765-d7a06f0cb855')
watch(()=>route.name==='nativeFocus'?String(route.params.kbId||''):'',value=>{if(value)selectedKB.value=value},{immediate:true,flush:'sync'})
const kb=computed(()=>auth.isLoggedIn?selectedKB.value:''),session=computed(()=>storageKey(String(auth.currentUserId),String(auth.effectiveTenantId),kb.value))
const model=useNativeFocus(kb,session),openFocus=()=>void router.push({name:'nativeFocus',params:{kbId:selectedKB.value}})
provide(focusContextKey,{kb,session,model,openFocus})
</script>
<template><slot /></template>
