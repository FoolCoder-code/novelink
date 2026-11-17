<script setup lang="ts">
import './tokens.css'
import './base.css'
import { useLabel } from '@/i18n/label'
import { computed, ref } from 'vue'
import UiButton from './UiButton.vue'
import { ICONS, type IconName } from './icons'
import UiIcon from './UiIcon.vue'
import UiIconButton from './UiIconButton.vue'
import UiInput from './UiInput.vue'
import UiSelect from './UiSelect.vue'
import UiSlider from './UiSlider.vue'
import UiSwitch from './UiSwitch.vue'
import UiStack from './UiStack.vue'
import UiTabs from './UiTabs.vue'
import UiChoice from './UiChoice.vue'
import UiContextMenu from './UiContextMenu.vue'
import UiOriginBadge from './UiOriginBadge.vue'
import UiViewBar from './UiViewBar.vue'
import type { MenuItem, MenuRow } from '@/composables/menuModel'
import SlotField from '@/components/slots/SlotField.vue'
import VisualDateRange from '@/components/datepicker/VisualDateRange.vue'
import { GREGORIAN } from '@/timeline/rulesetMath'
import { useCalendarStore } from '@/stores/calendar'
import type { DateRangeValue } from '@/db/slots'
import type { SlotKind } from '@/api/world'
import type { Options, Value } from '@/db/slots'
import UiDisclosure from './UiDisclosure.vue'
import UiField from './UiField.vue'
import UiMenu from './UiMenu.vue'
import UiMenuItem from './UiMenuItem.vue'
import UiMeter from './UiMeter.vue'
import UiPanel from './UiPanel.vue'
import UiRow from './UiRow.vue'
import UiRows from './UiRows.vue'
import UiShapeMark from './UiShapeMark.vue'
import UiStat from './UiStat.vue'
import UiStatusMark from './UiStatusMark.vue'
import UiSwitchRow from './UiSwitchRow.vue'
import UiTextarea from './UiTextarea.vue'
import UiTag from './UiTag.vue'
import UiStats from './UiStats.vue'
import UiTimeline from './UiTimeline.vue'
import type { AxisView } from './timelineMath'
import type { AxisTick, LaneDef } from './timelineTypes'

const label = useLabel()

const themes = [
  { id: 'light', name: () => label('日間', 'Day') },
  { id: 'dark', name: () => label('目錄', 'Catalogue') },
] as const
const variants = ['primary', 'secondary', 'ghost'] as const
const states = [
  { id: 'default', name: () => label('預設', 'Default') },
  { id: 'hover', name: () => label('懸停', 'Hover'), cls: 'is-hover' },
  { id: 'active', name: () => label('按下', 'Pressed'), cls: 'is-active' },
  { id: 'focus', name: () => label('焦點', 'Focus'), cls: 'is-focus' },
  { id: 'disabled', name: () => label('停用', 'Disabled'), disabled: true },
  { id: 'loading', name: () => label('載入中', 'Loading'), loading: true },
] as const

const fieldStates = [
  { id: 'default', name: () => label('預設', 'Default') },
  { id: 'hover', name: () => label('懸停', 'Hover'), cls: 'is-hover' },
  { id: 'focus', name: () => label('焦點', 'Focus'), cls: 'is-focus' },
  { id: 'disabled', name: () => label('停用', 'Disabled'), disabled: true },
  { id: 'invalid', name: () => label('錯誤', 'Invalid'), invalid: true },
] as const
const sliderStates = fieldStates.filter((state) => state.id !== 'invalid')

const switchStates = [
  { id: 'off', name: () => label('關', 'Off'), on: false },
  { id: 'on', name: () => label('開', 'On'), on: true },
  { id: 'hover', name: () => label('懸停', 'Hover'), on: false, cls: 'is-hover' },
  { id: 'focus', name: () => label('焦點', 'Focus'), on: true, cls: 'is-focus' },
  { id: 'disabled-off', name: () => label('停用(關)', 'Disabled off'), on: false, disabled: true },
  { id: 'disabled-on', name: () => label('停用(開)', 'Disabled on'), on: true, disabled: true },
] as const
const iconStates = [
  { id: 'default', name: () => label('預設', 'Default') },
  { id: 'hover', name: () => label('懸停', 'Hover'), cls: 'is-hover' },
  { id: 'active', name: () => label('按下', 'Pressed'), cls: 'is-active' },
  { id: 'focus', name: () => label('焦點', 'Focus'), cls: 'is-focus' },
  { id: 'disabled', name: () => label('停用', 'Disabled'), disabled: true },
] as const
const iconNames = Object.keys(ICONS) as IconName[]
const menuOpen = ref(false)
// The date fields read the calendar from the store; the gallery has no backend, so it holds the built-in one.
useCalendarStore().rulesets = [{ ...GREGORIAN, origin: 'builtin', yearHours: 8760 } as never]
const fieldLookup = { names: { e1: '灰港商會', e2: '船工公會' }, search: async () => [], typeOf: () => ({ name: '勢力', shape: 'hexagon', color: 'entity-faction' }) }
const choice = ref('novel')
const dateRange = ref<DateRangeValue>({ start: { year: 417, month: 3, day: 2, hour: null }, end: { year: 417, month: 6, day: 20, hour: null }, precision: 'day' })
// Every simple field kind in three states, so the one place that can show them all is the gallery.
const fieldKinds: { kind: SlotKind; options: Options; value: Value }[] = [
  { kind: 'TEXT', options: {}, value: '林默' },
  { kind: 'NUMBER', options: { integer: false, min: null, max: null, unit: '歲' }, value: 31 },
  { kind: 'SELECT', options: { choices: [{ id: 'a', label: '謹慎' }, { id: 'b', label: '沉默' }] }, value: 'a' },
  { kind: 'MULTI_SELECT', options: { choices: [{ id: 'a', label: '謹慎' }, { id: 'b', label: '沉默' }, { id: 'c', label: '固執' }] }, value: ['a', 'b'] },
  { kind: 'TAGS', options: {}, value: ['主角', '信差'] },
  { kind: 'IMAGE', options: { multiple: false }, value: null },
  { kind: 'DATE', options: { rulesetId: 'gregorian' }, value: { year: 417, month: 3, day: 2 } },
  { kind: 'DATE_RANGE', options: { rulesetId: 'gregorian' }, value: { start: { year: 417, month: 3, day: 2, hour: null }, end: { year: 418, month: 1, day: 9, hour: null }, precision: 'day' } },
  { kind: 'LIST', options: { itemFields: [{ id: 'n', name: '名稱', kind: 'TEXT', options: {} }] }, value: [{ n: '灰港' }, { n: '白鴉塔' }] },
  { kind: 'TABLE', options: { defaultView: 'table', columns: [{ id: 'n', name: '名稱', kind: 'TEXT', options: {} }, { id: 'a', name: '年齡', kind: 'NUMBER', options: { integer: true, min: null, max: null, unit: '' } }] }, value: [{ n: '林默', a: 31 }] },
  { kind: 'RELATION', options: { targetTypeId: null, multiple: true }, value: ['e1', 'e2'] },
] as never
const slotFieldStates = [
  { id: 'own', state: 'own' as const, error: null },
  { id: 'invalid', state: 'own' as const, error: 'x' },
  { id: 'inherited', state: 'inherited' as const, error: null },
]
const fieldValues = ref<Record<string, Value>>({})
const viewGroup = ref('type')
const viewSort = ref('name')
const viewMode = ref('table')
const menuAt = ref<{ x: number; y: number } | null>(null)
function openMenu(event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  menuAt.value = { x: rect.left, y: rect.bottom + 4 }
}
const menuRows = computed<MenuRow[]>(() => [
  { id: 'rename', label: label('重新命名', 'Rename'), danger: false, run: () => {} } as MenuItem,
  { id: 'move', label: label('移動', 'Move'), danger: false, disabledReason: label('沒有可移入的位置', 'Nowhere to move to'), run: () => {} } as MenuItem,
  { id: 'sep', separator: true },
  { id: 'delete', label: label('刪除', 'Delete'), danger: true, run: () => {} } as MenuItem,
])
const rowOn = ref(false)
const choiceOptions = [
  { value: 'blank', label: label('空白', 'Blank'), desc: label('只有一個場景', 'One scene') },
  { value: 'novel', label: label('長篇小說', 'Novel'), desc: label('卷／章／場景', 'Volumes / chapters / scenes') },
  { value: 'short', label: label('短篇', 'Short story'), desc: label('單一文件', 'One document') },
]
const shapeNames = ['circle', 'diamond', 'triangle', 'hexagon', 'rounded-square']

const view = ref('plot')
const viewTabs = [
  { id: 'plot', label: '線圖' },
  { id: 'list', label: '清單' },
]
const scaleTabs = [
  { id: 'hour', label: '時' },
  { id: 'day', label: '日' },
  { id: 'month', label: '月' },
  { id: 'year', label: '年', disabled: true },
]
const scale = ref('month')
const pulse = ref(false)

// Days since 1 February. Events 2 days apart (28 Feb and 2 Mar) are the dense case; the three on the first of a month sit exactly on a tick.
const timelineView: AxisView = { start: -1, pxPerUnit: 8 }
const timelineTicks: AxisTick[] = [
  { at: 0, label: '2 月', sub: '417' },
  { at: 28, label: '3 月' },
  { at: 59, label: '4 月' },
]
const timelineLanes: LaneDef[] = [
  {
    id: 'main',
    name: '主線',
    color: 'var(--cat-lane-1)',
    events: [
      { id: 'stone', at: 10, name: '潮汐石現世', date: '02/11' },
      { id: 'tariff', at: 27, name: '關稅調整', date: '02/28' },
      { id: 'clash', at: 29, name: '與海關署衝突', date: '03/02', selected: true, conflict: true },
      { id: 'night', at: 41, name: '倉庫之夜', date: '03/14' },
    ],
  },
  {
    id: 'tide',
    name: '潮汐',
    color: 'var(--cat-lane-2)',
    shape: 'circle',
    events: [
      { id: 'feb', at: 0, name: '二月朔', date: '02/01' },
      { id: 'mar', at: 28, name: '三月朔', date: '03/01' },
    ],
  },
  { id: 'group', name: '群組共用', color: 'var(--cat-lane-3)', shape: 'diamond', events: [{ id: 'apr', at: 59, name: '四月朔', date: '04/01' }] },
]
const text = ref('林默')
const kind = ref('character')
const zoom = ref(60)
const kinds = [
  { value: 'character', name: () => label('角色', 'Character') },
  { value: 'place', name: () => label('地點', 'Place') },
  { value: 'event', name: () => label('事件', 'Event') },
]
</script>

<template>
  <main class="gallery" :aria-label="label('介面元件庫', 'UI gallery')">
    <h1 class="gallery__title">{{ label('介面元件庫(僅開發用)', 'UI gallery (development only)') }}</h1>
    <div class="gallery__themes">
      <section v-for="theme in themes" :key="theme.id" class="cat-root gallery__panel" :data-theme="theme.id" :aria-label="theme.name()">
        <h2 class="gallery__heading">{{ theme.name() }}</h2>
        <h3 class="gallery__group">{{ label('按鈕', 'Button') }}</h3>
        <div v-for="variant in variants" :key="variant" class="gallery__row">
          <UiButton
            v-for="state in states"
            :key="state.id"
            :variant="variant"
            :class="'cls' in state ? state.cls : undefined"
            :disabled="'disabled' in state ? state.disabled : false"
            :loading="'loading' in state ? state.loading : false"
          >{{ state.name() }}</UiButton>
        </div>

        <h3 class="gallery__group">{{ label('輸入框', 'Input') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in fieldStates" :key="state.id" class="gallery__field">
            <label :for="`${theme.id}-input-${state.id}`">{{ state.name() }}</label>
            <UiInput
              :id="`${theme.id}-input-${state.id}`"
              v-model="text"
              :placeholder="label('搜尋標題', 'Search titles')"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
              :invalid="'invalid' in state ? state.invalid : false"
            />
          </div>
        </div>
        <h3 class="gallery__group">{{ label('選單', 'Select') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in fieldStates" :key="state.id" class="gallery__field">
            <label :for="`${theme.id}-select-${state.id}`">{{ state.name() }}</label>
            <UiSelect
              :id="`${theme.id}-select-${state.id}`"
              v-model="kind"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
              :invalid="'invalid' in state ? state.invalid : false"
            >
              <option v-for="option in kinds" :key="option.value" :value="option.value">{{ option.name() }}</option>
            </UiSelect>
          </div>
        </div>
        <h3 class="gallery__group">{{ label('滑桿', 'Slider') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in sliderStates" :key="state.id" class="gallery__field">
            <label :for="`${theme.id}-slider-${state.id}`">{{ state.name() }}</label>
            <UiSlider
              :id="`${theme.id}-slider-${state.id}`"
              v-model="zoom"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
            />
          </div>
        </div>
        <h3 class="gallery__group">{{ label('時間軸', 'Timeline') }}</h3>
        <div class="gallery__scroll">
          <UiTimeline :ticks="timelineTicks" :lanes="timelineLanes" :view="timelineView" :width="488" :pulse="pulse" />
        </div>
        <h3 class="gallery__group">{{ label('開關', 'Switch') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in switchStates" :key="state.id" class="gallery__field gallery__field--inline">
            <UiSwitch
              :id="`${theme.id}-switch-${state.id}`"
              :model-value="state.on"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
            />
            <label :for="`${theme.id}-switch-${state.id}`">{{ state.name() }}</label>
          </div>
          <div class="gallery__field gallery__field--inline">
            <UiSwitch :id="`${theme.id}-switch-pulse`" v-model="pulse" />
            <label :for="`${theme.id}-switch-pulse`">{{ label('脈衝線', 'Pulse lines') }}</label>
          </div>
        </div>
        <h3 class="gallery__group">{{ label('分頁', 'Tabs') }}</h3>
        <div class="gallery__row">
          <UiTabs v-model="view" :tabs="viewTabs" :label="label('檢視', 'View')" />
          <UiTabs v-model="scale" :tabs="scaleTabs" :label="label('尺度', 'Scale')" />
        </div>
        <h3 class="gallery__group">{{ label('圖示', 'Icons') }}</h3>
        <div class="gallery__row">
          <span v-for="name in iconNames" :key="name" class="gallery__icon">
            <UiIcon :name="name" :size="20" />
            <span>{{ name }}</span>
          </span>
        </div>
        <h3 class="gallery__group">{{ label('圖示按鈕', 'Icon button') }}</h3>
        <div class="gallery__row">
          <UiIconButton
            v-for="state in iconStates"
            :key="state.id"
            icon="plus"
            :label="`${label('新增', 'Add')} · ${state.name()}`"
            :class="'cls' in state ? state.cls : undefined"
            :disabled="'disabled' in state ? state.disabled : false"
          />
        </div>
        <h3 class="gallery__group">{{ label('表單', 'Form') }}</h3>
        <UiStack>
        <UiField :label="label('範本', 'Template')" :label-id="`${theme.id}-choice-label`">
          <UiChoice v-model="choice" :labelledby="`${theme.id}-choice-label`" :options="choiceOptions" />
        </UiField>
        <UiField :label="label('名稱', 'Name')" :for="`${theme.id}-field-name`" invalid>
          <UiInput :id="`${theme.id}-field-name`" invalid />
        </UiField>
          <UiField :label="label('備註', 'Notes')" :for="`${theme.id}-field-notes`">
            <UiTextarea :id="`${theme.id}-field-notes`" rows="3" />
          </UiField>
        </UiStack>
        <UiSwitchRow :id="`${theme.id}-row-switch`" :label="label('右側面板常駐', 'Keep the right panel visible')" :hint="label('關閉時，右側面板只在有內容時顯示', 'Shown only when it has content')" v-model="rowOn" />
        <h3 class="gallery__group">{{ label('欄位', 'Fields') }}</h3>
        <div class="gallery__fieldgrid">
          <SlotField
            v-for="entry in fieldKinds.flatMap((kind) => slotFieldStates.map((st) => ({ kind, st })))"
            :key="`${entry.kind.kind}-${entry.st.id}`"
            :label="`${entry.kind.kind} · ${entry.st.id}`"
            :kind="entry.kind.kind"
            :options="entry.kind.options"
            :model-value="fieldValues[`${entry.kind.kind}-${entry.st.id}`] ?? entry.kind.value"
            :state="entry.st.state"
            :error="entry.st.error"
            group-name="灰港群組"
            :lookup="fieldLookup"
            @update:model-value="fieldValues[`${entry.kind.kind}-${entry.st.id}`] = $event"
          />
        </div>
        <h3 class="gallery__group">{{ label('日期選擇器', 'Date picker') }}</h3>
        <VisualDateRange v-model="dateRange" :ruleset="GREGORIAN" />
        <VisualDateRange :model-value="dateRange" :ruleset="GREGORIAN" locked />
        <h3 class="gallery__group">{{ label('檢視列與右鍵選單', 'View bar and context menu') }}</h3>
        <div class="gallery__row">
          <UiOriginBadge origin="group" />
          <UiOriginBadge origin="project" current />
          <UiOriginBadge origin="overridden" />
          <UiOriginBadge origin="timeline" />
        </div>
        <UiViewBar
          :group-options="[{ value: 'type', label: label('類型', 'Type') }, { value: 'none', label: label('無', 'None') }]"
          :sort-options="[{ value: 'name', label: label('名稱', 'Name') }, { value: 'count', label: label('次數', 'Count') }]"
          :view-options="[{ value: 'list', label: label('清單', 'List'), icon: 'list' }, { value: 'table', label: label('表格', 'Table'), icon: 'table' }, { value: 'grid', label: label('方格', 'Grid'), icon: 'grid' }]"
          v-model:group="viewGroup"
          v-model:sort="viewSort"
          v-model:view="viewMode"
        />
        <div class="gallery__row">
          <UiButton :id="`${theme.id}-open-menu`" @click="openMenu">{{ label('開啟右鍵選單', 'Open the context menu') }}</UiButton>
        </div>
        <h3 class="gallery__group">{{ label('數據', 'Data') }}</h3>
        <UiStats>
          <UiStat :label="label('條目', 'Entries')" value="4" :note="label('2 類型', '2 types')" />
          <UiStat :label="label('關係', 'Relations')" value="2" />
          <UiStat :label="label('事件', 'Events')" value="2" />
        </UiStats>
        <UiPanel :title="label('條目分佈', 'Entries by type')">
          <UiRows>
            <UiRow v-for="(shape, index) in shapeNames" :key="shape">
              <UiShapeMark :shape="shape" :color="`var(--cat-lane-${(index % 3) + 1})`" />
              {{ shape }}
              <template #meter><UiMeter :ratio="(index + 1) / 5" :color="`var(--cat-lane-${(index % 3) + 1})`" /></template>
              <template #end>{{ index + 1 }}</template>
            </UiRow>
            <UiRow>{{ label('不帶長條的列', 'A row without a meter') }}<template #end>3</template></UiRow>
          </UiRows>
        </UiPanel>
        <div class="gallery__row">
          <UiStatusMark state="open" :label="label('使用中', 'In use')" />
          <UiStatusMark state="closed" :label="label('未開啟', 'Not open')" />
          <UiStatusMark state="missing" :label="label('找不到', 'Missing')" />
          <UiTag>PROJECT</UiTag>
          <UiTag>GROUP</UiTag>
          <UiTag :remove-label="label('移除', 'Remove')">{{ label('奇幻', 'Fantasy') }}</UiTag>
          <UiMenu v-model:open="menuOpen" :label="label('更多動作', 'More actions')">
            <UiMenuItem>{{ label('封存', 'Archive') }}</UiMenuItem>
            <UiMenuItem disabled>{{ label('刪除群組', 'Delete group') }}</UiMenuItem>
          </UiMenu>
        </div>
        <UiDisclosure :title="label('孤立條目', 'Entries with no relations')">
          <template #lead>1</template>
          <UiRows><UiRow>Lone</UiRow></UiRows>
        </UiDisclosure>
        <UiDisclosure :title="label('未出現在任何事件的角色', 'Characters in no event')" :expandable="false">
          <template #lead>0</template>
        </UiDisclosure>
      </section>
    </div>
    <UiContextMenu
      v-if="menuAt"
      :x="menuAt.x"
      :y="menuAt.y"
      :rows="menuRows"
      :label="label('範例選單', 'Sample menu')"
      @select="menuAt = null"
      @dismiss="menuAt = null"
    />
  </main>
</template>

<style scoped>
.gallery {
  padding: var(--cat-space-5);
}

.gallery__title {
  margin: 0 0 var(--cat-space-4);
  font-size: var(--cat-text-lg);
}

.gallery__themes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--cat-space-4);
}

@media (max-width: 1100px) {
  .gallery__themes {
    grid-template-columns: minmax(0, 1fr);
  }
}

.gallery__panel {
  padding: var(--cat-space-5);
  border: 1px solid var(--cat-line);
}

.gallery__heading {
  margin: 0 0 var(--cat-space-4);
  font-size: var(--cat-text-lg);
  font-weight: 700;
}

.gallery__fieldgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--cat-space-3); align-items: start; }

.gallery__group {
  margin: 0 0 var(--cat-space-3);
  color: var(--cat-sub);
  font-size: var(--cat-text-md);
  font-weight: 500;
}

.gallery__fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--cat-space-4);
  margin-bottom: var(--cat-space-4);
}

.gallery__field {
  display: flex;
  flex-direction: column;
  gap: var(--cat-space-1);
}

.gallery__field label {
  color: var(--cat-sub);
  font-size: var(--cat-text-sm);
}

.gallery__field--inline {
  flex-direction: row;
  align-items: center;
  gap: var(--cat-space-3);
}

.gallery__icon {
  display: inline-flex;
  align-items: center;
  gap: var(--cat-space-2);
  font-size: var(--cat-text-sm);
}

.gallery__scroll {
  overflow-x: auto;
  margin-bottom: var(--cat-space-4);
}

.gallery__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cat-space-3);
  margin-bottom: var(--cat-space-4);
}
</style>
