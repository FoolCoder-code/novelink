<script setup lang="ts">
import { ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { MERGE_WINDOW_RANGE, RETENTION_RANGE, useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiStack from '@/ui/UiStack.vue'

const snapshots = useSnapshotSettingsStore()
const label = useLabel()
const mergeInvalid = ref(false)
const retentionInvalid = ref(false)

/** An empty field is no number at all, so the store rejects it. */
function numberOf(field: HTMLInputElement) {
  return field.value.trim() === '' ? NaN : Number(field.value)
}

/** Shows the saved value again, so a clamped or rejected entry does not stay in the field. */
async function commitMerge(event: Event) {
  const field = event.target as HTMLInputElement
  mergeInvalid.value = !(await snapshots.setMergeWindowMinutes(numberOf(field)))
  field.value = String(snapshots.mergeWindowMinutes)
}

async function commitRetention(event: Event) {
  const field = event.target as HTMLInputElement
  retentionInvalid.value = !(await snapshots.setRetention(numberOf(field)))
  field.value = String(snapshots.retention)
}
</script>

<template>
  <UiPanel heading-id="settings-snapshots" :title="label('版本歷程', 'Version history')">
    <UiStack>
      <UiField :label="label('最大合併時間範圍(分鐘)', 'Max merge window (minutes)')" for="snapshot-merge-window" :invalid="mergeInvalid">
        <UiInput
          id="snapshot-merge-window"
          type="number"
          class="nl-snapshot-field__number"
          :min="MERGE_WINDOW_RANGE.min"
          :max="MERGE_WINDOW_RANGE.max"
          step="1"
          :model-value="String(snapshots.mergeWindowMinutes)"
          :aria-label="label('最大合併時間範圍(分鐘)', 'Max merge window (minutes)')"
          :invalid="mergeInvalid"
          @keydown.enter.prevent="commitMerge"
          @blur="commitMerge"
        />
      </UiField>
      <UiField :label="label('每個場景保留份數', 'Snapshots kept per scene')" for="snapshot-retention" :invalid="retentionInvalid">
        <UiInput
          id="snapshot-retention"
          type="number"
          class="nl-snapshot-field__number"
          :min="RETENTION_RANGE.min"
          :max="RETENTION_RANGE.max"
          step="1"
          :model-value="String(snapshots.retention)"
          :aria-label="label('每個場景保留份數', 'Snapshots kept per scene')"
          :invalid="retentionInvalid"
          @keydown.enter.prevent="commitRetention"
          @blur="commitRetention"
        />
      </UiField>
      <p class="nl-snapshot-note">
        {{ label('手動建立的快照不會被合併或優先刪除', 'Manual snapshots are never merged and are deleted last') }}
      </p>
    </UiStack>
  </UiPanel>
</template>

<style scoped>
.nl-snapshot-field__number { max-width: 160px; font-family: var(--cat-font-mono); }
.nl-snapshot-note { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
