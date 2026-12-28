<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { exportEntries, pickCsvFile } from '@/api/projectFolder'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { projectSettingsNav } from './projectSettingsNav'

const label = useLabel()
const session = useSessionStore()
const toast = useToastStore()

const navTitle = computed(() => label('專案設定', 'Project'))
const title = computed(() => label('專案設定 · 別名與匯出', 'Project settings · Aliases and export'))
const items = computed(() => projectSettingsNav(label))
const busy = ref(false)

async function exportCsv() {
  const file = await pickCsvFile(label('匯出條目與別名', 'Export entries and aliases'), `${session.info?.name || 'novelink'}.csv`)
  if (file === null) return
  busy.value = true
  try {
    await exportEntries(file, {
      handle: label('代號', 'Handle'),
      name: label('名稱', 'Name'),
      entryType: label('類型', 'Type'),
      source: label('來源', 'Source'),
      aliasKey: label('別名鍵', 'Alias key'),
      alias: label('別名', 'Alias'),
      own: label('本專案', 'Project'),
      group: label('群組', 'Group'),
    })
    toast.push(label(`已匯出到 ${file}`, `Exported to ${file}`), 'success')
  } catch (error) {
    toast.pushError(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="export">
    <SettingsCard
      heading-id="export-title"
      :title="label('匯出條目與別名', 'Export entries and aliases')"
      :info="label('CSV 檔，每個別名一列；沒有別名的條目一列。也包含從群組繼承的條目', 'A CSV file with a row for each alias, and one row for an entry without any. Entries inherited from the group are included')"
    >
      <div>
        <button type="button" class="nl-btn nl-btn--secondary nl-export__run" :disabled="busy" @click="exportCsv">
          <Download :size="16" aria-hidden="true" />{{ label('匯出 CSV', 'Export CSV') }}
        </button>
      </div>
    </SettingsCard>
  </SettingsLayout>
</template>

<style scoped>
.nl-export__run { gap: 6px; }
</style>
