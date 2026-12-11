<script setup lang="ts">
import { useLabel } from '@/i18n/label'

/** What a missing project or group says about itself: where it was, why it may be gone, what to do. */
defineProps<{ path: string }>()
const label = useLabel()
</script>

<template>
  <div class="nl-missing">
    <p class="nl-missing__path" :title="path">{{ path }}</p>
    <p class="nl-missing__hint">
      {{
        label(
          '找不到這個資料夾，可能已被移動、改名，或所在的磁碟未連接。請重新定位，或從清單移除（檔案不受影響）。',
          'This folder cannot be found. It may have been moved or renamed, or its drive is not connected. Locate it again, or remove it from the list (files are untouched).',
        )
      }}
    </p>
  </div>
</template>

<style scoped>
.nl-missing { display: grid; gap: 2px; min-width: 0; }

.nl-missing p { margin: 0; }

.nl-missing__path {
  overflow: hidden;
  color: var(--danger);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nl-missing__hint { color: var(--ink-muted); font-size: 13px; line-height: 18px; }
</style>
