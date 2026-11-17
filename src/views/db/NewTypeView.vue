<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { createType } from '@/api/world'
import { colorVar, ENTITY_COLOR_TOKENS, normalizeHexColor, SHAPES, type EntityColorToken, type HexColor, type Shape } from '@/db/entityVisual'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import UiButton from '@/ui/UiButton.vue'
import UiChoice from '@/ui/UiChoice.vue'
import UiColorInput from '@/ui/UiColorInput.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPage from '@/ui/UiPage.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'

const CUSTOM = 'custom'
const DEFAULT_CUSTOM: HexColor = '#808080'
type ColorChoice = EntityColorToken | typeof CUSTOM

const db = useDbStore()
const toast = useToastStore()
const session = useSessionStore()
const router = useRouter()
const label = useLabel()

const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const name = ref('')
const shape = ref<Shape>('circle')
const colorChoice = ref<ColorChoice>(ENTITY_COLOR_TOKENS[0])
const customColor = ref<string>(DEFAULT_CUSTOM)
const attempted = ref(false)
const submitting = ref(false)
const nameInput = ref<{ $el: HTMLInputElement } | null>(null)

const SHAPE_NAMES: Record<Shape, [string, string]> = {
  circle: ['圓', 'Circle'],
  diamond: ['菱形', 'Diamond'],
  triangle: ['三角形', 'Triangle'],
  hexagon: ['六邊形', 'Hexagon'],
  'rounded-square': ['圓角方形', 'Rounded square'],
}
const COLOR_NAMES: Record<EntityColorToken, [string, string]> = {
  'entity-character': ['角色色', 'Character color'],
  'entity-location': ['地點色', 'Location color'],
  'entity-item': ['物品色', 'Item color'],
  'entity-faction': ['勢力色', 'Faction color'],
  'entity-event': ['事件色', 'Event color'],
}

const shapeOptions = computed(() => SHAPES.map((value) => ({ value, label: label(...SHAPE_NAMES[value]) })))
const colorOptions = computed(() => [
  ...ENTITY_COLOR_TOKENS.map((value) => ({ value: value as string, label: label(...COLOR_NAMES[value]) })),
  { value: CUSTOM, label: label('自訂', 'Custom') },
])
const chosenColor = computed<string>(() =>
  colorChoice.value === CUSTOM ? normalizeHexColor(customColor.value as HexColor) : colorChoice.value,
)

const trimmed = computed(() => name.value.trim())
const duplicate = computed(
  () => trimmed.value !== '' && db.types.some((t) => t.entryType.name.trim().toLowerCase() === trimmed.value.toLowerCase()),
)
const problem = computed(() => {
  if (trimmed.value === '') return label('請輸入名稱', 'Enter a name')
  return duplicate.value ? label('已有同名類型', 'A type with this name exists') : ''
})
const invalid = computed(() => attempted.value && problem.value !== '')

onMounted(() => nameInput.value?.$el.focus())

async function submit() {
  if (submitting.value) return
  attempted.value = true
  if (problem.value) {
    toast.push(problem.value, 'error')
    nameInput.value?.$el.focus()
    return
  }
  submitting.value = true
  try {
    const created = await createType(trimmed.value, chosenColor.value, shape.value)
    try {
      await db.refresh()
    } catch {
      /* the list reload is best-effort */
    }
    await router.push(`${prefix.value}/${created.id}`)
  } catch (e) {
    toast.pushError(e, label('建立失敗', 'Create failed'));
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="cat-root nt">
    <UiPage :title="label('新增類型', 'New type')">
      <form class="nt__form" novalidate @submit.prevent="submit">
        <UiField :label="label('名稱', 'Name')" for="nt-name" :invalid="invalid">
          <UiInput id="nt-name" ref="nameInput" v-model="name" maxlength="40" autocomplete="off" :invalid="invalid" />
        </UiField>

        <UiField :label="label('形狀', 'Shape')" label-id="nt-shape">
          <UiChoice v-model="shape" :options="shapeOptions" labelledby="nt-shape" @update:model-value="shape = $event as Shape">
            <template #option="{ option }">
              <UiShapeMark :shape="option.value" :color="colorVar(chosenColor)" />
              {{ option.label }}
            </template>
          </UiChoice>
        </UiField>

        <UiField :label="label('顏色', 'Color')" label-id="nt-color">
          <UiChoice v-model="colorChoice" :options="colorOptions" labelledby="nt-color" @update:model-value="colorChoice = $event as ColorChoice">
            <template #option="{ option }">
              <UiShapeMark :shape="shape" :color="option.value === CUSTOM ? customColor : colorVar(option.value)" />
              {{ option.label }}
            </template>
          </UiChoice>
          <UiColorInput v-if="colorChoice === CUSTOM" v-model="customColor" :aria-label="label('自訂顏色', 'Custom color')" />
        </UiField>

        <div class="nt__preview">
          <span class="nt__preview-label">{{ label('預覽', 'Preview') }}</span>
          <p class="nt__preview-row">
            <UiShapeMark :shape="shape" :color="colorVar(chosenColor)" :size="16" />
            <span class="nt__preview-name">{{ trimmed }}</span>
          </p>
        </div>

        <footer class="nt__actions">
          <UiButton :to="prefix">{{ label('取消', 'Cancel') }}</UiButton>
          <UiButton type="submit" variant="primary" :disabled="submitting">{{ label('建立類型', 'Create') }}</UiButton>
        </footer>
      </form>
    </UiPage>
  </section>
</template>

<style scoped>
.nt { height: 100%; overflow-y: auto; }
.nt__form { display: flex; flex-direction: column; gap: var(--cat-space-4); max-width: 540px; }
.nt__preview { display: grid; gap: var(--cat-space-1); }
.nt__preview-label { font: 500 var(--cat-text-sm) / 1.4 var(--cat-font-sans); }
.nt__preview-row { display: flex; align-items: center; gap: var(--cat-space-2); margin: 0; min-height: 24px; }
.nt__preview-name { font: 500 var(--cat-text-md) / 1.3 var(--cat-font-sans); overflow-wrap: anywhere; }
.nt__actions { display: flex; justify-content: flex-end; gap: var(--cat-space-2); }
</style>
