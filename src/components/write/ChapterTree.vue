<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, FileText, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { moveManuscriptNode, type ManuscriptNode, type NodeKind } from '@/api/manuscript'
import ContextMenu from '@/components/ContextMenu.vue'
import ItemRow from '@/components/ItemRow.vue'
import { useTreeDrag, type DragRowHit } from '@/composables/useTreeDrag'
import type { MenuId, MenuItem, MenuRow } from '@/composables/menuModel'
import { useTreeMenu, type MoveState } from '@/composables/useTreeMenu'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { formatCount } from '@/utils/manuscriptText'
import { outdentTarget, resolveTarget, type DropTarget } from '@/write/treeDrag'

interface Row {
  node: ManuscriptNode
  depth: number
  branch: boolean
  expanded: boolean
  setSize: number
  position: number
}

/** A menu snapshot taken when it opens, so the chosen action acts on the node the user saw. */
interface OpenMenu {
  rows: MenuRow[]
  x: number
  y: number
  returnTo: HTMLElement
}

const props = defineProps<{
  nodes: ManuscriptNode[]
  counts: Record<string, number>
  total: number
  selectedId: string | null
  renamingId: string | null
  /** The project writes in chapters, so nothing here makes a scene. */
  noScenes?: boolean
}>()

const emit = defineEmits<{
  select: [id: string]
  create: [parentId: string | null, kind: NodeKind]
  startRename: [id: string]
  rename: [id: string, title: string]
  cancelRename: []
  remove: [id: string]
  move: [id: string, delta: number]
  /** Fired after a drag or a keyboard reparent, so the parent reloads the tree. */
  moved: [id: string]
}>()

const label = useLabel()
const toast = useToastStore()
const treeMenu = useTreeMenu()
const treeEl = ref<HTMLElement | null>(null)
const liveText = ref('')
const collapsed = ref(new Set<string>())
const focusId = ref<string | null>(null)
const draft = ref('')
const menu = ref<OpenMenu | null>(null)
const rowItems = new Map<string, InstanceType<typeof ItemRow>>()
// Read when needed: a row's element is not there yet when its component is.
const rowEl = (id: string) => rowItems.get(id)?.row
let renameEl: HTMLInputElement | null = null
let settled = false

const byId = computed(() => new Map(props.nodes.map((node) => [node.id, node])))

const childrenOf = computed(() => {
  const map = new Map<string | null, ManuscriptNode[]>()
  for (const node of [...props.nodes].sort((a, b) => a.sort - b.sort)) {
    const siblings = map.get(node.parentId) ?? []
    siblings.push(node)
    map.set(node.parentId, siblings)
  }
  return map
})

/** Visible rows in document order. Collapsed branches hide their descendants. */
const rows = computed<Row[]>(() => {
  const out: Row[] = []
  const walk = (parentId: string | null, depth: number) => {
    const siblings = childrenOf.value.get(parentId) ?? []
    siblings.forEach((node, index) => {
      const branch = childrenOf.value.has(node.id)
      const expanded = branch && !collapsed.value.has(node.id)
      out.push({ node, depth, branch, expanded, setSize: siblings.length, position: index + 1 })
      if (expanded) walk(node.id, depth + 1)
    })
  }
  walk(null, 0)
  return out
})

const tabStop = computed(() => {
  const ids = rows.value.map((row) => row.node.id)
  if (focusId.value && ids.includes(focusId.value)) return focusId.value
  if (props.selectedId && ids.includes(props.selectedId)) return props.selectedId
  return ids[0] ?? null
})

const activeNode = computed(() => {
  const id = focusId.value ?? props.selectedId
  return id ? (byId.value.get(id) ?? null) : null
})

const siblingsOfActive = computed(() => {
  const node = activeNode.value
  return node ? (childrenOf.value.get(node.parentId) ?? []) : []
})

const activeIndex = computed(() => siblingsOfActive.value.findIndex((node) => node.id === activeNode.value?.id))

function countOf(node: ManuscriptNode): number {
  return props.counts[node.id] ?? 0
}

function titleOf(id: string): string {
  return byId.value.get(id)?.title ?? ''
}

function setRowItem(id: string, item: unknown) {
  if (item) rowItems.set(id, item as InstanceType<typeof ItemRow>)
  else rowItems.delete(id)
}

function setRenameEl(el: unknown) {
  renameEl = el instanceof HTMLInputElement ? el : null
}

function focusRow(id: string) {
  focusId.value = id
  rowEl(id)?.focus()
}

function toggle(id: string) {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
}

function activate(row: Row) {
  if (row.branch) toggle(row.node.id)
  else emit('select', row.node.id)
}

function onRowClick(row: Row) {
  if (drag.consumeClick()) return
  if (props.renamingId === row.node.id) return
  focusRow(row.node.id)
  activate(row)
}

function moveStateOf(node: ManuscriptNode): MoveState {
  const siblings = childrenOf.value.get(node.parentId) ?? []
  const index = siblings.findIndex((sibling) => sibling.id === node.id)
  return { canMoveUp: index > 0, canMoveDown: index >= 0 && index < siblings.length - 1 }
}

function anchorOf(el: HTMLElement, at?: { x: number; y: number }): { x: number; y: number } {
  if (at && (at.x || at.y)) return at
  const rect = el.getBoundingClientRect()
  return { x: rect.left + 16, y: rect.bottom }
}

function openCreateMenu(anchor: HTMLElement) {
  const subject = activeNode.value
  menu.value = { rows: treeMenu.creationRows(subject, (id) => runMenuItem(id, subject), props.noScenes), ...anchorOf(anchor), returnTo: anchor }
}

function openNodeMenu(node: ManuscriptNode, anchor: HTMLElement, at?: { x: number; y: number }) {
  focusRow(node.id)
  menu.value = {
    rows: treeMenu.nodeRows(node, moveStateOf(node), (id) => runMenuItem(id, node), props.noScenes),
    ...anchorOf(anchor, at),
    returnTo: anchor,
  }
}

function onRowContext(event: MouseEvent, row: Row) {
  event.preventDefault()
  openNodeMenu(row.node, event.currentTarget as HTMLElement, { x: event.clientX, y: event.clientY })
}

function onCreateClick(event: MouseEvent) {
  openCreateMenu(event.currentTarget as HTMLElement)
}

function runMenuItem(id: MenuId, subject: ManuscriptNode | null) {
  const target = treeMenu.creationTarget(id, subject)
  if (target) {
    emit('create', target.parentId, target.kind)
    return
  }
  if (!subject) return
  if (id === 'rename') emit('startRename', subject.id)
  else if (id === 'moveUp') emit('move', subject.id, -1)
  else if (id === 'moveDown') emit('move', subject.id, 1)
  else if (id === 'delete') emit('remove', subject.id)
}

function onMenuSelect(item: MenuItem) {
  const open = menu.value
  menu.value = null
  if (!open) return
  void item.run()
  // Rename moves focus to its input, so only the other actions hand focus back.
  if (item.id !== 'rename' && open.returnTo.isConnected) open.returnTo.focus()
}

function onMenuDismiss(returnFocus: boolean) {
  const returnTo = menu.value?.returnTo
  menu.value = null
  if (returnFocus && returnTo?.isConnected) void nextTick(() => returnTo.focus())
}

defineExpose({ openCreateMenu })

function parentRowIndex(rowsList: Row[], index: number): number {
  const depth = rowsList[index]?.depth ?? 0
  for (let i = index - 1; i >= 0; i--) {
    if ((rowsList[i]?.depth ?? 0) < depth) return i
  }
  return -1
}

function onKeydown(event: KeyboardEvent, row: Row, index: number) {
  if (event.target !== event.currentTarget) return
  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    event.preventDefault()
    openNodeMenu(row.node, event.currentTarget as HTMLElement)
    return
  }
  const list = rows.value
  const go = (target: number) => {
    const next = list[target]
    if (next) focusRow(next.node.id)
  }
  const id = row.node.id
  let handled = true
  if (event.altKey && event.key === 'ArrowUp') moveAmongSiblings(row.node, -1)
  else if (event.altKey && event.key === 'ArrowDown') moveAmongSiblings(row.node, 1)
  else if (event.altKey && event.key === 'ArrowLeft') outdent(row.node)
  else if (event.altKey && event.key === 'ArrowRight') indent(row.node)
  else if (event.key === 'ArrowDown') go(index + 1)
  else if (event.key === 'ArrowUp') go(index - 1)
  else if (event.key === 'Home') go(0)
  else if (event.key === 'End') go(list.length - 1)
  else if (event.key === 'ArrowRight') {
    if (row.branch && !row.expanded) toggle(id)
    else if (row.expanded) go(index + 1)
  } else if (event.key === 'ArrowLeft') {
    if (row.expanded) toggle(id)
    else go(parentRowIndex(list, index))
  } else if (event.key === 'Enter' || event.key === ' ') activate(row)
  else if (event.key === 'F2') emit('startRename', id)
  else if (event.key === 'Delete') emit('remove', id)
  else handled = false
  if (handled) event.preventDefault()
}

function finishRename(commit: boolean) {
  const id = props.renamingId
  if (id === null || settled) return
  settled = true
  const title = draft.value.trim()
  if (commit && title !== '' && title !== titleOf(id)) emit('rename', id, title)
  else emit('cancelRename')
  focusRow(id)
}

function onRenameKeydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.key === 'Enter') {
    event.preventDefault()
    finishRename(true)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    finishRename(false)
  }
}

// Expands the ancestors of a node so it is rendered and can take focus.
function reveal(id: string | null) {
  let parentId = id ? (byId.value.get(id)?.parentId ?? null) : null
  const next = new Set(collapsed.value)
  while (parentId !== null) {
    next.delete(parentId)
    parentId = byId.value.get(parentId)?.parentId ?? null
  }
  collapsed.value = next
}

watch(
  () => props.renamingId,
  async (id) => {
    if (id === null) return
    reveal(id)
    settled = false
    draft.value = titleOf(id)
    await nextTick()
    renameEl?.focus()
    renameEl?.select()
  },
)

watch(() => props.selectedId, reveal)

function expandRow(id: string) {
  if (!collapsed.value.has(id)) return
  toggle(id)
}

function hitTest(_x: number, y: number): DragRowHit | null {
  for (const row of rows.value) {
    const el = rowEl(row.node.id)
    if (!el) continue
    const rect = el.getBoundingClientRect()
    if (y >= rect.top && y < rect.bottom) return { id: row.node.id, top: rect.top, height: rect.height }
  }
  return null
}

const drag = useTreeDrag({
  nodes: () => props.nodes,
  hitTest,
  container: () => treeEl.value,
  onExpand: expandRow,
  onDrop: commitDrop,
})
const { draggedId, active, pointer, target } = drag
const ghostTitle = computed(() => (draggedId.value ? titleOf(draggedId.value) : ''))

function dropClass(id: string): Record<string, boolean> {
  const indicator = target.value?.rowId === id ? target.value.indicator : null
  return {
    'is-drop-before': indicator === 'before',
    'is-drop-after': indicator === 'after',
    'is-drop-inside': indicator === 'inside',
  }
}

function onRowPointerDown(event: PointerEvent, row: Row) {
  if (event.button !== 0 || props.renamingId === row.node.id) return
  if ((event.target as HTMLElement).closest('input')) return
  drag.onPress(row.node.id, event.clientX, event.clientY)
  const el = event.currentTarget as HTMLElement
  el.setPointerCapture?.(event.pointerId)
}

async function commitDrop(id: string, dropAt: DropTarget) {
  const title = titleOf(id)
  try {
    await moveManuscriptNode(id, dropAt.parentId, dropAt.index)
  } catch (error) {
    toast.pushError(error)
    return
  }
  liveText.value = label(`已移動「${title}」`, `Moved "${title}"`)
  emit('moved', id)
}

async function moveByKeyboard(node: ManuscriptNode, dropAt: DropTarget | null) {
  if (!dropAt) {
    toast.push(label('無法移動到這裡', 'Cannot move here'), 'error')
    return
  }
  await commitDrop(node.id, dropAt)
}

function outdent(node: ManuscriptNode) {
  void moveByKeyboard(node, outdentTarget(props.nodes, node.id))
}

function indent(node: ManuscriptNode) {
  const siblings = childrenOf.value.get(node.parentId) ?? []
  const previous = siblings[siblings.findIndex((sibling) => sibling.id === node.id) - 1]
  void moveByKeyboard(node, previous ? resolveTarget(props.nodes, node.id, previous.id, 'inside') : null)
}

function moveAmongSiblings(node: ManuscriptNode, delta: number) {
  emit('move', node.id, delta)
  const state = moveStateOf(node)
  if (delta < 0 ? state.canMoveUp : state.canMoveDown) liveText.value = label(`已移動「${node.title}」`, `Moved "${node.title}"`)
}

</script>

<template>
  <section
    class="nl-chapters"
    :class="{ 'is-dragging': active, 'is-invalid': active && !target }"
    :aria-label="label('章節', 'Chapters')"
  >
    <header class="nl-chapters__head">
      <h2 class="nl-chapters__title">{{ label('章節', 'Chapters') }}</h2>
      <button
        type="button"
        class="nl-chapters__icon-btn"
        aria-haspopup="menu"
        :aria-label="label('新增', 'New')"
        @click="onCreateClick"
      >
        <Plus aria-hidden="true" />
      </button>
    </header>

    <div v-if="nodes.length === 0" class="nl-chapters__empty">
      <span class="nl-chapters__empty-icon" aria-hidden="true"><Pencil /></span>
      <p>{{ label('還沒有章節', 'No chapters yet') }}</p>
      <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" aria-haspopup="menu" @click="onCreateClick">
        {{ label('新增第一章', 'Add first chapter') }}
      </button>
    </div>

    <template v-else>
      <div
        ref="treeEl"
        role="tree"
        class="nl-chapters__tree"
        :aria-label="label('章節樹', 'Chapter tree')"
      >
        <ItemRow
          v-for="(row, index) in rows"
          :key="row.node.id"
          :ref="(item) => setRowItem(row.node.id, item)"
          role="treeitem"
          class="nl-chapters__row"
          :class="{ 'is-dragged': draggedId === row.node.id, ...dropClass(row.node.id) }"
          :style="{ '--depth': row.depth }"
          :name="row.node.title"
          :selected="row.node.id === selectedId"
          :aria-level="row.depth + 1"
          :aria-setsize="row.setSize"
          :aria-posinset="row.position"
          :aria-expanded="row.branch ? row.expanded : undefined"
          :tabindex="row.node.id === tabStop ? 0 : -1"
          @click="onRowClick(row)"
          @pointerdown="onRowPointerDown($event, row)"
          @contextmenu="onRowContext($event, row)"
          @keydown="onKeydown($event, row, index)"
          @focus="focusId = row.node.id"
        >
          <template #leading>
            <component
              :is="row.branch ? (row.expanded ? ChevronDown : ChevronRight) : FileText"
              class="nl-chapters__glyph"
              aria-hidden="true"
            />
          </template>
          <template v-if="renamingId === row.node.id" #name>
            <input
              :ref="setRenameEl"
              v-model="draft"
              type="text"
              class="nl-chapters__rename"
              :aria-label="label('標題', 'Title')"
              @keydown="onRenameKeydown"
              @blur="finishRename(true)"
              @click.stop
            />
          </template>
          <template #trailing><span class="nl-chapters__count">{{ formatCount(countOf(row.node)) }}</span></template>
        </ItemRow>
      </div>

      <div
        v-if="active && ghostTitle"
        class="nl-chapters__ghost"
        aria-hidden="true"
        :style="{ left: `${pointer.x + 12}px`, top: `${pointer.y + 12}px` }"
      >
        {{ ghostTitle }}
      </div>

      <p class="nl-chapters__live" aria-live="polite">{{ liveText }}</p>

      <div
        v-if="activeNode"
        role="toolbar"
        class="nl-chapters__actions"
        :aria-label="label('章節操作', 'Chapter actions')"
      >
        <button
          type="button"
          class="nl-chapters__icon-btn"
          aria-haspopup="menu"
          :aria-label="label('新增', 'New')"
          @click="onCreateClick"
        >
          <Plus aria-hidden="true" />
        </button>
        <button
          type="button"
          class="nl-chapters__icon-btn"
          :aria-label="label('重新命名', 'Rename')"
          @click="emit('startRename', activeNode.id)"
        >
          <Pencil aria-hidden="true" />
        </button>
        <button
          type="button"
          class="nl-chapters__icon-btn"
          :aria-label="label('上移', 'Move up')"
          :disabled="activeIndex <= 0"
          @click="emit('move', activeNode.id, -1)"
        >
          <ArrowUp aria-hidden="true" />
        </button>
        <button
          type="button"
          class="nl-chapters__icon-btn"
          :aria-label="label('下移', 'Move down')"
          :disabled="activeIndex < 0 || activeIndex >= siblingsOfActive.length - 1"
          @click="emit('move', activeNode.id, 1)"
        >
          <ArrowDown aria-hidden="true" />
        </button>
        <button
          type="button"
          class="nl-chapters__icon-btn nl-chapters__icon-btn--danger"
          :aria-label="label('刪除', 'Delete')"
          @click="emit('remove', activeNode.id)"
        >
          <Trash2 aria-hidden="true" />
        </button>
      </div>

      <footer class="nl-chapters__total">
        <span>{{ label('全書', 'TOTAL') }}</span>
        <span class="nl-chapters__count">{{ formatCount(total) }}</span>
      </footer>
    </template>

    <ContextMenu
      v-if="menu"
      :x="menu.x"
      :y="menu.y"
      :rows="menu.rows"
      :label="label('章節選單', 'Chapter menu')"
      @select="onMenuSelect"
      @dismiss="onMenuDismiss"
    />
  </section>
</template>

<style scoped>
.nl-chapters {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  font-family: var(--font-sans);
  color: var(--ink);
}

.nl-chapters__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 12px 0 16px;
}

.nl-chapters__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.nl-chapters__icon-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  cursor: pointer;
}

.nl-chapters__icon-btn:hover:not(:disabled) {
  background: var(--surface-0);
}

.nl-chapters__icon-btn:disabled {
  color: var(--ink-disabled);
  cursor: not-allowed;
}

.nl-chapters__icon-btn--danger:hover:not(:disabled) {
  color: var(--danger);
}

.nl-chapters__icon-btn:focus-visible,
.nl-chapters__rename:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-chapters__icon-btn svg,
.nl-chapters__glyph,
.nl-chapters__empty-icon svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nl-chapters__tree {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding: 2px 8px;
}

/* The rows are ItemRow's own elements, out of reach of this scope. */
.nl-chapters :deep(.nl-chapters__row) {
  gap: 6px;
  padding: 0 8px 0 calc(8px + var(--depth) * 16px);
  cursor: pointer;
  user-select: none;
}

.nl-chapters :deep(.nl-chapters__row.is-dragged) {
  opacity: 0.4;
}

.nl-chapters :deep(.nl-chapters__row.is-drop-before) {
  box-shadow: inset 0 2px 0 var(--accent);
}

.nl-chapters :deep(.nl-chapters__row.is-drop-after) {
  box-shadow: inset 0 -2px 0 var(--accent);
}

.nl-chapters :deep(.nl-chapters__row.is-drop-inside) {
  background: var(--accent-tint);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.nl-chapters.is-dragging {
  user-select: none;
}

.nl-chapters.is-dragging .nl-chapters__tree {
  cursor: grabbing;
}

.nl-chapters.is-invalid .nl-chapters__tree {
  cursor: not-allowed;
}

.nl-chapters__ghost {
  position: fixed;
  z-index: 50;
  max-width: 240px;
  overflow: hidden;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: var(--shadow-popover);
  color: var(--ink);
  font-size: 13px;
  white-space: nowrap;
  text-overflow: ellipsis;
  pointer-events: none;
}

.nl-chapters__live {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.nl-chapters__glyph {
  flex: none;
  color: var(--ink-muted);
}

[aria-selected='true'] > .nl-chapters__glyph,
[aria-selected='true'] .nl-chapters__count {
  color: var(--accent-text);
}

.nl-chapters__rename {
  flex: 1;
  min-width: 0;
  height: 22px;
  padding: 0 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink);
  font: inherit;
}

.nl-chapters__count {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.nl-chapters__actions {
  display: flex;
  gap: 2px;
  padding: 4px 8px;
  border-top: 1px solid var(--border);
}

.nl-chapters__total {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 40px;
  padding: 0 16px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--ink-muted);
}

.nl-chapters__total .nl-chapters__count {
  color: var(--ink);
}

.nl-chapters__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 16px;
  text-align: center;
  color: var(--ink-muted);
  font-size: 13px;
}

.nl-chapters__empty p {
  margin: 0;
}

.nl-chapters__empty-icon {
  display: grid;
  place-items: center;
  color: var(--ink-muted);
}
</style>
