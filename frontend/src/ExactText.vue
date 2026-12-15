<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const model = defineModel<string>({ required: true })
const rejected = ref(false)
const normalize = (s: string) => s.replace(/\r\n?/g, '\n')

// Convert textarea offsets back to the original UTF-16 indices.
function offset(n: number) {
  let i = 0
  while (n-- > 0) {
    i += model.value.startsWith('\r\n', i) ? 2 : 1
  }
  return i
}

function paste(event: ClipboardEvent) {
  const area = event.target as HTMLTextAreaElement
  if (!event.clipboardData?.types.includes('text/plain')) {
    rejected.value = true
    return
  }
  const raw = event.clipboardData.getData('text/plain')
  const start = area.selectionStart
  model.value = model.value.slice(0, offset(start)) + raw + model.value.slice(offset(area.selectionEnd))
  const pos = start + normalize(raw).length
  nextTick(() => area.setSelectionRange(pos, pos))
  rejected.value = false
}

function input(event: Event) {
  const area = event.target as HTMLTextAreaElement
  const before = normalize(model.value)
  const after = area.value
  let left = 0
  while (left < area.selectionStart && left < before.length && before[left] === after[left]) {
    left++
  }
  let end = before.length
  let right = after.length
  while (right > area.selectionStart && end > left && before[end - 1] === after[right - 1]) {
    end--
    right--
  }
  model.value = model.value.slice(0, offset(left)) + after.slice(left, right) + model.value.slice(offset(end))
}
</script>

<template>
  <textarea :value="normalize(model)" autocomplete="off" spellcheck="false" autocorrect="off"
    autocapitalize="off" @input="input" @paste.prevent="paste" @drop.prevent="rejected = true" />
  <small v-if="rejected" role="alert">{{ t('ws.invalidPaste') }}</small>
</template>
