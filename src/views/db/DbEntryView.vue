<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useEntryContext } from '@/components/db/entry/entryContext'
import type { DraftField } from '@/components/db/entry/useEntryDraft'
import HandleField from '@/components/db/entry/HandleField.vue'
import NameField from '@/components/db/entry/NameField.vue'
import SlotField from '@/components/slots/SlotField.vue'
import UiButton from '@/ui/UiButton.vue'
import UiHelp from '@/ui/UiHelp.vue'
import type { EffectiveEntry } from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { TIME_SYSTEM_KEY, type RelationOptions } from '@/db/slots'

const route = useRoute()
const db = useDbStore()
const ctx = useEntryContext()
const label = useLabel()
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const entryLookup = computed(() => ({ ...db.lookup, ownerId: entryId.value }))
const entry = computed(() => ctx.entry.value)
const draft = ctx.draft
const identityReadonly = computed(() => entry.value.source !== 'own')
const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const noSlots = computed(() => db.slots[typeId.value]?.length === 0)
const slotsReady = computed(() => db.slots[typeId.value] !== undefined)
const emptyText = computed(() => label('欄位定義條目的資料，新增後才能填寫', 'Fields define what each entry holds'))

function targetName(f: DraftField): string | undefined {
  const target = (f.options as RelationOptions).targetTypeId
  return target ? db.typeById(target)?.entryType.name : undefined
}

// Name and handle save on their own; the layout keeps the header and @mention in step.
function onIdentityChanged(next: EffectiveEntry) {
  ctx.setEntry(next)
  void db.refresh().catch(() => undefined)
}

const handleWarnTick = ref(0)

function onNameChanged(next: EffectiveEntry, warning: string | null) {
  onIdentityChanged(next)
  if (warning) handleWarnTick.value += 1
}
</script>

<template>
  <div class="dbe-entry">
    <div class="dbe-entry__identity">
      <NameField
        :key="`name-${entryId}`"
        :entry-id="entryId"
        :name="entry.name"
        :source="entry.source"
        @changed="onNameChanged"
      />
      <HandleField
        :key="`handle-${entryId}`"
        :entry-id="entryId"
        :handle="entry.handle"
        :handle-sync="entry.handleSync"
        :handle-conflict="ctx.handleConflict.value"
        :readonly="identityReadonly"
        :warn-tick="handleWarnTick"
        @changed="onIdentityChanged"
      />
    </div>
    <p v-if="ctx.draftLoading.value" class="dbe-entry__status">{{ label('載入中…', 'Loading…') }}</p>
    <template v-else-if="slotsReady">
      <p v-if="draft.isGroup.value" class="dbe-entry__hint">{{ label('這是群組條目。覆寫的欄位只影響這個專案。', 'This is a group entry. Overrides affect only this project.') }}</p>
      <div v-if="noSlots" class="dbe-entry__empty">
        <h2 class="dbe-entry__empty-title">{{ label('這個類型還沒有欄位', 'This type has no fields yet') }}</h2>
        <p class="dbe-entry__empty-text">{{ emptyText }}</p>
        <UiButton :to="`${prefix}/${typeId}/slots`" class="dbe-entry__empty-link">{{ label('前往欄位設計', 'Slot designer') }}</UiButton>
      </div>
      <div v-else class="dbe-entry__grid">
        <div
          v-for="f in draft.fieldList.value"
          :key="f.slot.id"
          :data-slot="f.slot.id"
          class="dbe-entry__cell"
          :class="{ 'dbe-entry__cell--wide': f.slot.kind === 'LONG_TEXT' }"
          @focusout="ctx.markTouched(f.slot.id)"
        >
          <SlotField
            :label="f.slot.name"
            :kind="f.slot.kind"
            :options="f.options"
            :model-value="f.value"
            :state="f.mode"
            :required="f.slot.required"
            :project="f.slot.origin === 'project'"
            :slot-overridden="f.slot.origin === 'overridden'"
            :timeline="f.slot.systemKey === TIME_SYSTEM_KEY"
            :lookup="entryLookup"
            :relation-target-name="f.slot.kind === 'RELATION' ? targetName(f) : undefined"
            :error="ctx.shownErrors.value[f.slot.id] ?? null"
            @update:model-value="ctx.edit(f.slot.id, $event)"
            @override="draft.override(f.slot.id)"
            @revert="draft.revert(f.slot.id)"
          />
          <UiHelp v-if="draft.isReverted(f.slot.id)" class="dbe-entry__revert">{{ label('儲存後套用群組值', 'Applies on save') }}</UiHelp>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dbe-entry { display: flex; flex-direction: column; gap: var(--cat-space-4); container-type: inline-size; }
.dbe-entry__identity { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--cat-space-4) var(--cat-space-5); padding-bottom: var(--cat-space-4); border-bottom: 1px solid var(--cat-line); }
.dbe-entry__status { display: flex; flex-direction: column; align-items: center; gap: var(--cat-space-2); padding: 48px var(--cat-space-4); color: var(--cat-sub); font: 400 var(--cat-text-md) / 1.4 var(--cat-font-sans); }
.dbe-entry__hint { margin: 0; padding: var(--cat-space-2) var(--cat-space-3); border-radius: var(--cat-radius); background: var(--cat-sel); color: var(--cat-sel-ink); font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); }
.dbe-entry__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--cat-space-4) var(--cat-space-5); }
.dbe-entry__empty { display: grid; justify-items: start; gap: var(--cat-space-2); padding: var(--cat-space-6); border: 1px dashed var(--cat-line); border-radius: var(--cat-radius); }
.dbe-entry__empty-title { margin: 0; color: var(--cat-ink); font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.dbe-entry__empty-text { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-md) / 1.4 var(--cat-font-sans); }
.dbe-entry__empty-link { margin-top: var(--cat-space-1); }
.dbe-entry__revert { margin: var(--cat-space-1) 0 0; }
.dbe-entry__cell { min-width: 0; }
.dbe-entry__cell--wide { grid-column: 1 / -1; }
/* Two columns hold at the design's ~850px detail width, so collapse only below 640px. */
@container (max-width: 640px) {
  .dbe-entry__grid, .dbe-entry__identity { grid-template-columns: minmax(0, 1fr); }
}
</style>
