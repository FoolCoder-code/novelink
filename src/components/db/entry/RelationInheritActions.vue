<script setup lang="ts">
import { inheritEntryRelations, previewRestoreEntryRelations, restoreEntryRelations } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { recordSaved } from '@/stores/saveStamp'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{ entryId: string; inherited: boolean }>()
const emit = defineEmits<{ changed: [] }>()

const toast = useToastStore()
const confirm = useConfirmStore()
const label = useLabel()

async function changeInheritance(write: () => Promise<boolean>) {
  try {
    await write()
  } catch (e) {
    toast.pushError(e)
    return
  }
  emit('changed')
}

function inheritRelations() {
  return changeInheritance(() => recordSaved(inheritEntryRelations(props.entryId)))
}

async function restoreRelations() {
  let removed: number
  try {
    removed = await previewRestoreEntryRelations(props.entryId)
  } catch (e) {
    toast.pushError(e)
    return
  }
  const ok = await confirm.ask({
    title: label('還原關係與稱呼', 'Restore relations and aliases'),
    text: label(
      `還原會丟掉此條目在專案中對關係與稱呼的修改，並移除專案中 ${removed} 條自有的關係，回到群組的內容。`,
      `Restore drops the project changes to relations and aliases, removes ${removed} project-owned relations, and returns to the group.`,
    ),
    confirmLabel: label('還原', 'Restore'),
    danger: true,
  })
  if (ok) await changeInheritance(() => recordSaved(restoreEntryRelations(props.entryId)))
}
</script>

<template>
  <span v-if="inherited" class="nl-tag rt__inherited">{{ label('已繼承', 'Inherited') }}</span>
  <button v-if="!inherited" type="button" class="nl-btn nl-btn--secondary nl-btn--sm rt__inherit" @click="inheritRelations">
    {{ label('繼承此條目的關係與稱呼', 'Inherit relations and aliases') }}
  </button>
  <button v-else type="button" class="nl-btn nl-btn--secondary nl-btn--sm rt__restore" @click="restoreRelations">
    {{ label('還原', 'Restore') }}
  </button>
  <span v-if="!inherited" class="nl-help">{{ label('稱呼請在群組頁面或繼承後設定', 'Set aliases in the group page or after inheriting') }}</span>
</template>
