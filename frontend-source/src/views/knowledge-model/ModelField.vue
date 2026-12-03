<script setup lang="ts">
import { computed } from 'vue'
import { newRecord, recordKey } from './recordOps'

defineOptions({ name: 'ModelField' })
const props = defineProps<{ modelValue: any; fieldKey: string; path: string; metadata: any; readonly?: boolean; siblings?: any }>()
const emit = defineEmits<{ 'update:modelValue': [value: any]; 'remove-record': [record: {path: string; id: string; name: string}]; 'open-source':[id:string] }>()
const refs = computed(() => props.metadata.references)
const dynamic = computed(() => ['entity_types', 'relations', 'profiles', 'evidence_kinds', 'stages', 'applications', 'page_families', 'dimensions', 'facts'].some(k => props.path.slice(0, props.path.lastIndexOf('/')).endsWith('/' + k)))
const locked = computed(() => !!props.readonly || (props.metadata.readonly_prefixes || []).some((p: string) => props.path === p || props.path.startsWith(p + '/')) || props.metadata.locked_keys.includes(props.fieldKey) || (!props.metadata.labels[props.fieldKey] && !dynamic.value))
const label = computed(() => props.metadata.labels[props.fieldKey] || (Object.values(refs.value).flat() as any[]).find((v: any) => v.value === props.fieldKey)?.label || '其他系统设置')
const isObject = computed(() => props.modelValue !== null && typeof props.modelValue === 'object' && !Array.isArray(props.modelValue))
const isArray = computed(() => Array.isArray(props.modelValue))
const isRecordList = computed(() => isArray.value && (extensible.value || props.modelValue.some((v: any) => v !== null && typeof v === 'object')))
const referenceKind = computed(() => {
  if (['source_refs', 'source_ids', 'source_id', 'sources','inspected_source_ids'].includes(props.fieldKey)) return 'source'
  if (['from', 'to', 'prerequisites', 'parent_id', 'capability_ids', 'audience_ids', 'scenario_ids', 'channel_ids', 'form_ids', 'module_ids', 'course_ids', 'exercise_ids', 'method_ids', 'audience_ids_any', 'related_course_ids', 'default_channel_ids', 'default_form'].includes(props.fieldKey)) return 'entity'
  if (['task_types', 'selection_order', 'stage_order', 'task_type', 'task_id'].includes(props.fieldKey)) return 'task'
  if (props.fieldKey === 'choice_ids') return 'choice'
  if (['root_types', 'domain', 'range', 'from_types','to_types','entity_types','entity_type', 'types', 'type'].includes(props.fieldKey)) return 'entity_type'
  if (['relation_types', 'relationship_types', 'relations', 'relation'].includes(props.fieldKey)) return 'relation_type'
  if (props.fieldKey === 'skill_ids') return 'skill'
  if (props.fieldKey === 'knowledge_bases') return 'knowledge_base'
  if (props.fieldKey === 'evidence_kind') return 'evidence_kind'
  return ''
})
const options = computed(() => {
  if(props.metadata.field_options?.[props.fieldKey])return props.metadata.field_options[props.fieldKey]
  if (referenceKind.value) return refs.value[referenceKind.value]||[]
  if (props.fieldKey === 'default' && Array.isArray(props.siblings?.values)) return props.siblings.values.map((v: any) => ({ value: v.id, label: v.name }))
  if (props.fieldKey === 'status') return [{ value: 'proposed', label: '拟设计' }, { value: 'documented', label: '已有记录' }]
  return []
})
const inputId = computed(() => 'model-' + props.path.replace(/[^a-zA-Z0-9_-]/g, '-'))
function updateChild(key: string | number, value: any) {
  const next = Array.isArray(props.modelValue) ? [...props.modelValue] : { ...props.modelValue }
  next[key] = value
  emit('update:modelValue', next)
}
function selectMultiple(event: Event) {
  const target = event.target as HTMLSelectElement
  if (target.value && !props.modelValue.includes(target.value)) emit('update:modelValue', [...props.modelValue, target.value])
  target.value = ''
}
function addRecord(item: any) {
  if (!item) return
  const clone = newRecord(props.metadata.record_templates?.[props.path]?.[0] || item, 'user_' + crypto.randomUUID().replaceAll('-', ''))
  emit('update:modelValue', [...props.modelValue, clone])
}
function displayValue(value: any) {
  const selected = options.value.find((v: any) => v.value === value)
  if (selected) return selected.label
  const known: Record<string, string> = { implemented_model_not_proven_effect: '模型已实现，效果尚未验证', proposed: '拟设计', documented_content: '原件记载', design_mapping: '分析或教学设计', value_interpretation: '有限范围的价值表达', weknora_document: '知识库原件', design_note: '设计说明', plan_only: '仅提出计划', evidence_gap_driven: '按证据缺口查找', optional_task_view: '按任务选择', course: '课程体系', module: '课程模块', value_claim: '价值主张' }
  return known[String(value)] || String(value ?? '')
}
const extensible = computed(() => !locked.value && (props.path === 'model/instances.yaml/nodes' || props.path === 'model/instances.yaml/edges'))
</script>

<template>
  <div v-if="!metadata.hidden_keys?.includes(fieldKey)" class="model-field" :class="{ 'model-field--group': isObject || isRecordList }">
    <template v-if="isObject">
      <details open>
        <summary>{{ label }} <small v-if="locked">只读</small></summary>
        <div class="model-nested">
          <ModelField v-for="(value, key) in modelValue" :key="String(key)" :field-key="String(key)" :path="path + '/' + key" :model-value="value" :metadata="metadata" :readonly="locked" :siblings="modelValue" @update:model-value="updateChild(String(key), $event)" @remove-record="emit('remove-record', $event)" @open-source="emit('open-source',$event)" />
        </div>
      </details>
    </template>
    <template v-else-if="isRecordList">
      <div class="record-heading"><h3>{{ label }} <small>{{ modelValue.length }} 项</small></h3><button v-if="extensible" type="button" class="record-icon" :aria-label="'新增' + label" :title="'新增' + label" @click="addRecord(modelValue[0] || metadata.record_templates?.[path]?.[0])">＋</button></div>
      <p v-if="extensible && !modelValue.length" class="field-help">暂无记录，点击＋添加。</p>
      <details v-for="(item, index) in modelValue" :key="item.id || index" :data-record-id="item.id" :open="item.id===metadata.focus_entity" class="model-record">
        <summary><span>{{ item.name || item.title || item.id && '记录 ' + (Number(index) + 1) || '规则 ' + (Number(index) + 1) }}</span><button v-if="extensible" type="button" class="record-icon record-remove" :disabled="metadata.protected_record_ids?.includes(item.id)" :aria-label="'删除' + (item.name || '关系记录')" :title="metadata.protected_record_ids?.includes(item.id)?'本人稳定身份保留':'删除记录'" @click.stop.prevent="emit('remove-record', {path: path + '/' + index, id: recordKey(item), name: item.name || '关系记录'})">－</button></summary>
        <div class="model-nested">
          <ModelField v-for="(value, key) in item" :key="String(key)" :field-key="String(key)" :path="path + '/' + index + '/' + key" :model-value="value" :metadata="metadata" :readonly="locked" :siblings="item" @update:model-value="updateChild(index, { ...item, [key]: $event })" @remove-record="emit('remove-record', $event)" @open-source="emit('open-source',$event)" />
          <button v-if="item.source_id||item.document_id" type="button" class="secondary" @click="emit('open-source',item.source_id||item.id)">回看原件 ↗</button>
          <button v-if="extensible" type="button" class="secondary" @click="addRecord(item)">再新增一条记录</button>
        </div>
      </details>
    </template>
    <template v-else>
      <label :for="inputId">{{ label }} <small v-if="locked">只读</small></label>
      <template v-if="locked">
        <p v-if="isArray" class="model-readonly">{{ modelValue.map(displayValue).join('；') || '暂无' }}</p>
        <p v-else class="model-readonly">{{ displayValue(modelValue) || '暂无' }}</p>
      </template>
      <div v-else-if="options.length">
        <div v-if="isArray" class="model-selected">
          <button v-for="value in modelValue" :key="value" type="button" class="secondary" :aria-label="'移除已选' + displayValue(value)" @click="emit('update:modelValue', modelValue.filter((v: string) => v !== value))">{{ displayValue(value) }} ×</button>
        </div>
        <select :id="inputId" :value="isArray ? '' : modelValue" @change="isArray ? selectMultiple($event) : emit('update:modelValue', ($event.target as HTMLSelectElement).value)">
          <option value="" disabled>{{ isArray ? '添加一个选项…' : '请选择' }}</option>
          <option v-for="option in options.filter((o: any) => !isArray || !modelValue.includes(o.value))" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
      <div v-else-if="isArray" class="model-text-list">
        <div v-for="(value, index) in modelValue" :key="index" class="model-list-line">
          <input :id="inputId + '-' + index" :aria-label="label + '第' + (Number(index) + 1) + '项'" :value="value" @input="updateChild(index, ($event.target as HTMLInputElement).value)" />
          <button type="button" :aria-label="'移除' + label + '第' + (Number(index) + 1) + '项（草稿）'" class="secondary" @click="emit('update:modelValue', modelValue.filter((_: any, i: number) => i !== index))">移除</button>
        </div>
        <button type="button" class="secondary" @click="emit('update:modelValue', [...modelValue, ''])">添加一项</button>
      </div>
      <input v-else-if="typeof modelValue === 'boolean'" :id="inputId" type="checkbox" :checked="modelValue" @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)" />
      <input v-else-if="typeof modelValue === 'number'" :id="inputId" type="number" :value="modelValue" @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))" />
      <textarea v-else :id="inputId" :value="modelValue" :rows="String(modelValue).length > 70 ? 3 : 2" @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)" />
      <p v-if="isArray && options.length && !locked" class="field-help">可逐项添加；点击已选项可移除。内部编号由系统保留。</p>
    </template>
  </div>
</template>

<style scoped>
.model-field { margin: 0 0 18px; }
.model-field label { display: block; margin-bottom: 7px; font-weight: 550; }
small { font-size: 12px; font-weight: normal; color: var(--td-text-color-secondary, #6b7280); margin-left: 8px; }
summary { cursor: pointer; padding: 12px 0; font-weight: 600; }
h3 { font-size: 15px; }
.record-heading { display: flex; align-items: center; justify-content: space-between; }
.model-record > summary { display: flex; align-items: center; gap: 10px; }
.model-record > summary::before { content: '▸'; }
.model-record[open] > summary::before { content: '▾'; }
.record-icon { width: 30px; height: 30px; padding: 0; border: 1px solid #d7dfd8; border-radius: 6px; background: transparent; color: #07865b; font-size: 22px; cursor: pointer; }
.record-remove { margin-left: auto; color: #9b3425; }
.model-record { border: 1px solid var(--td-component-border, #e4e8e6); border-radius: 10px; padding: 0 14px; margin: 10px 0; }
.model-nested { padding: 10px 0 2px 14px; border-left: 2px solid var(--td-component-border, #e4e8e6); }
textarea, select, input:not([type=checkbox]) { box-sizing: border-box; width: 100%; border: 1px solid var(--td-component-border, #cbd5cf); border-radius: 7px; padding: 9px 10px; background: var(--td-bg-color-container, #fff); color: inherit; font: inherit; font-size: 15px; }
textarea { resize: vertical; line-height: 1.6; }
input:focus-visible, textarea:focus-visible, select:focus-visible, button:focus-visible, summary:focus-visible { outline: 2px solid #07865b; outline-offset: 2px; }
.model-readonly { color: var(--td-text-color-secondary, #68716b); word-break: break-word; font-size: 13px; line-height: 1.65; white-space: pre-wrap; }
.model-list-line { display: flex; gap: 8px; margin-bottom: 8px; }
.model-list-line input { min-width: 0; flex: 1; }
.model-selected { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 8px; }
.secondary { border: 1px solid var(--td-component-border, #d8dfda); background: var(--td-bg-color-container, #fff); color: inherit; border-radius: 7px; padding: 7px 10px; cursor: pointer; white-space: nowrap; }
.field-help { color: var(--td-text-color-secondary, #68716b); font-size: 12px; line-height: 1.5; }
</style>
