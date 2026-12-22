<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { EffectiveRuleset } from '@/api/calendar'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useToastStore } from '@/stores/toast'
import { deleteNote } from '@/stores/undo'
import SettingsCard from '../SettingsCard.vue'
import RulesetCard from './RulesetCard.vue'
import RulesetEditor from './RulesetEditor.vue'
import RulesetTester from './RulesetTester.vue'
import { blankDraft, draftFrom, toInput, validateDraft, type DraftErrors, type RulesetDraft } from './rulesetDraft'

/** The origin this window owns. */
type OwnOrigin = 'project' | 'group'

const props = defineProps<{ own: OwnOrigin }>()

const label = useLabel()
const calendar = useCalendarStore()
const toast = useToastStore()
const confirm = useConfirmStore()
const dirtyStore = useDirtyStore()

const draft = ref<RulesetDraft | null>(null)
// Null while a new ruleset is being created.
const editingId = ref<string | null>(null)
// JSON of the draft as it was opened or last reverted. Dirty means the draft differs from it.
const opened = ref('')
const attempted = ref(false)
const saving = ref(false)
const selectedId = ref<string | null>(null)

const dirty = computed(() => draft.value !== null && JSON.stringify(draft.value) !== opened.value)
const errors = computed<DraftErrors>(() => (attempted.value && draft.value ? validateDraft(draft.value) : new Set()))
const owned = computed(() => calendar.rulesets.filter((ruleset) => isOwn(ruleset)))
const selected = computed(() => calendar.rulesets.find((ruleset) => ruleset.id === selectedId.value) ?? null)
const editing = computed(() => calendar.rulesets.find((ruleset) => ruleset.id === editingId.value) ?? null)
const editorTitle = computed(() =>
  editingId.value ? label('編輯曆法', 'Edit ruleset') : label('新增曆法', 'New ruleset'),
)

function isOwn(ruleset: EffectiveRuleset): boolean {
  return ruleset.origin === props.own
}

function ownIndex(ruleset: EffectiveRuleset): number {
  return owned.value.findIndex((item) => item.id === ruleset.id)
}

function openDraft(next: RulesetDraft, id: string | null) {
  draft.value = next
  editingId.value = id
  opened.value = JSON.stringify(next)
  attempted.value = false
  guard.markClean()
}

function close() {
  draft.value = null
  editingId.value = null
  attempted.value = false
  guard.markClean()
}

async function startCreate() {
  if (!(await dirtyStore.confirmDiscard())) return
  openDraft(blankDraft(), null)
}

async function startEdit(ruleset: EffectiveRuleset) {
  if (!(await dirtyStore.confirmDiscard())) return
  openDraft(draftFrom(ruleset), ruleset.id)
}

function revert() {
  if (!draft.value) return
  draft.value = JSON.parse(opened.value) as RulesetDraft
  attempted.value = false
}

// Throws when nothing was saved, so the unsaved-changes flow keeps the draft.
async function commit(): Promise<void> {
  const current = draft.value
  if (!current) return
  const input = toInput(current)
  if (!input) {
    attempted.value = true
    toast.push(label('請先修正標示的欄位', 'Fix the marked fields first'), 'error')
    throw new Error('invalid ruleset draft')
  }
  saving.value = true
  try {
    const saved = editingId.value
      ? await calendar.update(editingId.value, input)
      : await calendar.create(input)
    selectedId.value = saved.id
    close()
  } catch (error) {
    toast.pushError(error)
    throw error
  } finally {
    saving.value = false
  }
}

async function save() {
  try {
    await commit()
  } catch {
    /* the toast already explains the failure */
  }
}

const guard = useUnsavedGuard(`calendar:${props.own}`, { save: commit, discard: close })

watch(dirty, (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()))

async function remove(ruleset: EffectiveRuleset) {
  const ok = await confirm.ask({
    title: label('刪除曆法？', 'Delete ruleset?'),
    text: label(`刪除「${ruleset.name}」？${deleteNote().zh}`, `Delete "${ruleset.name}"? ${deleteNote().en}`),
    confirmLabel: label('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  try {
    await calendar.remove(ruleset.id)
  } catch (error) {
    toast.pushError(error)
    return
  }
  if (editingId.value === ruleset.id) close()
  if (selectedId.value === ruleset.id) selectedId.value = null
}

async function move(ruleset: EffectiveRuleset, delta: -1 | 1) {
  const ids = owned.value.map((item) => item.id)
  const from = ids.indexOf(ruleset.id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= ids.length) return
  const [moved] = ids.splice(from, 1)
  ids.splice(to, 0, moved!)
  try {
    await calendar.reorder(ids)
  } catch (error) {
    toast.pushError(error)
  }
}

function toggleTest(ruleset: EffectiveRuleset) {
  selectedId.value = selectedId.value === ruleset.id ? null : ruleset.id
}

onMounted(async () => {
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
})

defineExpose({ save, revert, dirty, saving })
</script>

<template>
  <div class="nl-calendar-settings">
    <div class="nl-calendar-settings__grid">
      <SettingsCard
        heading-id="calendar-list-title"
        :title="label('曆法', 'Calendar')"
        :subtitle="label('專案可用的曆法。內建與群組曆法唯讀。', 'Rulesets this project can use. Built-in and group rulesets are read-only.')"
      >
        <ul class="nl-calendar-settings__list" :aria-label="label('曆法列表', 'Rulesets')">
          <li v-for="ruleset in calendar.rulesets" :key="ruleset.id">
            <RulesetCard
              :ruleset="ruleset"
              :editable="isOwn(ruleset)"
              :can-move-up="ownIndex(ruleset) > 0"
              :can-move-down="ownIndex(ruleset) >= 0 && ownIndex(ruleset) < owned.length - 1"
              :selected="selectedId === ruleset.id"
              @test="toggleTest(ruleset)"
              @edit="startEdit(ruleset)"
              @delete="remove(ruleset)"
              @move="(delta) => move(ruleset, delta)"
            />
          </li>
        </ul>
        <div>
          <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="startCreate">
            {{ label('新增曆法', 'New ruleset') }}
          </button>
        </div>
      </SettingsCard>

      <div class="nl-calendar-settings__side">
        <SettingsCard
          v-if="draft"
          heading-id="calendar-editor-title"
          :title="editorTitle"
          :subtitle="label('名稱、每日時數、每時分數與月份順序。', 'Name, hours per day, minutes per hour and the month order.')"
        >
          <RulesetEditor v-model="draft" :errors="errors" :year-hours="editing?.yearHours ?? null" />
        </SettingsCard>

        <SettingsCard
          heading-id="calendar-test-title"
          :title="label('測試日期', 'Test a date')"
          :subtitle="label('未填的部分不檢查。測試使用已儲存的曆法。', 'Empty parts are not checked. Tests use the saved ruleset.')"
        >
          <RulesetTester :ruleset="selected" />
        </SettingsCard>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nl-calendar-settings__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}

.nl-calendar-settings__side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.nl-calendar-settings__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (max-width: 960px) {
  .nl-calendar-settings__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
