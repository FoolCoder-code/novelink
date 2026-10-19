<script setup lang="ts">
import { ref } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { MERGE_WINDOW_RANGE, RETENTION_RANGE, useSnapshotSettingsStore } from '@/stores/snapshotSettings'

const snapshots = useSnapshotSettingsStore()
const label = useLabel()
const mergeInput = ref<HTMLInputElement>()
const retentionInput = ref<HTMLInputElement>()
const mergeInvalid = ref(false)
const retentionInvalid = ref(false)

/** An empty field is no number at all, so the store rejects it. */
function numberOf(field: HTMLInputElement) {
  return field.value.trim() === '' ? NaN : Number(field.value)
}

/** Shows the saved value again, so a clamped or rejected entry does not stay in the field. */
async function commitMerge() {
  mergeInvalid.value = !(await snapshots.setMergeWindowMinutes(numberOf(mergeInput.value!)))
  mergeInput.value!.value = String(snapshots.mergeWindowMinutes)
}

async function commitRetention() {
  retentionInvalid.value = !(await snapshots.setRetention(numberOf(retentionInput.value!)))
  retentionInput.value!.value = String(snapshots.retention)
}
</script>

<template>
  <SettingsCard heading-id="settings-snapshots" :title="label('版本歷程', 'Version history')">
    <div class="nl-snapshot-field">
      <label for="snapshot-merge-window" class="nl-label">{{ label('最大合併時間範圍(分鐘)', 'Max merge window (minutes)') }}</label>
      <input
        id="snapshot-merge-window"
        ref="mergeInput"
        type="number"
        class="nl-input nl-snapshot-field__number"
        :min="MERGE_WINDOW_RANGE.min"
        :max="MERGE_WINDOW_RANGE.max"
        step="1"
        :value="snapshots.mergeWindowMinutes"
        :aria-label="label('最大合併時間範圍(分鐘)', 'Max merge window (minutes)')"
        :aria-invalid="mergeInvalid"
        @keydown.enter.prevent="commitMerge"
        @blur="commitMerge"
      />
    </div>
    <div class="nl-snapshot-field">
      <label for="snapshot-retention" class="nl-label">{{ label('每個場景保留份數', 'Snapshots kept per scene') }}</label>
      <input
        id="snapshot-retention"
        ref="retentionInput"
        type="number"
        class="nl-input nl-snapshot-field__number"
        :min="RETENTION_RANGE.min"
        :max="RETENTION_RANGE.max"
        step="1"
        :value="snapshots.retention"
        :aria-label="label('每個場景保留份數', 'Snapshots kept per scene')"
        :aria-invalid="retentionInvalid"
        @keydown.enter.prevent="commitRetention"
        @blur="commitRetention"
      />
    </div>
    <p class="nl-snapshot-note">
      {{ label('手動建立的快照不會被合併或優先刪除', 'Manual snapshots are never merged and are deleted last') }}
    </p>
  </SettingsCard>
</template>

<style scoped>
.nl-snapshot-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nl-snapshot-field__number {
  width: 120px;
  height: 32px;
  font-family: var(--font-mono);
  font-size: 11px;
}

.nl-snapshot-field__number[aria-invalid='true'] {
  border-color: var(--danger);
}

.nl-snapshot-field__number:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-snapshot-note {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}
</style>
