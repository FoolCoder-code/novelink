<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import { useLabel } from '@/i18n/label'

/** One titled block of settings. Cards are the only thing that a settings page stacks. */
defineProps<{
  title: string
  /** Explains the block, behind an icon beside the title. */
  info?: string
  headingId: string
  /** Saved but not wired to any feature yet. */
  notActive?: boolean
}>()

const label = useLabel()
</script>

<template>
  <section class="nl-settings-card" :aria-labelledby="headingId">
    <div class="nl-settings-card__head">
      <h2 :id="headingId" class="nl-settings-card__title">{{ title }}</h2>
      <InfoTip v-if="info" :id="`${headingId}-info`" :text="info" :trigger-label="`${title} ${label('說明', 'Info')}`" />
      <span v-if="notActive" class="nl-tag nl-settings-card__off">{{ label('尚未啟用', 'Not active yet') }}</span>
    </div>
    <slot />
  </section>
</template>

<style scoped>
.nl-settings-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
}

.nl-settings-card__head {
  display: flex;
  align-items: center;
  gap: 4px;
}

.nl-settings-card__title {
  margin: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings-card__off {
  margin-left: auto;
  color: var(--ink-muted);
}

/* A row reads: name, its tip, and the switch at the far end, so the switches of a card line up. */
.nl-settings-card :deep(.nl-switch) {
  gap: 4px;
  font-size: 14px;
  color: var(--ink);
}

.nl-settings-card :deep(.nl-switch label) {
  cursor: pointer;
}

.nl-settings-card :deep(.nl-switch__track) {
  margin-left: auto;
}

/* Fields of a set width give way in a narrow window. */
.nl-settings-card :deep(.nl-field),
.nl-settings-card :deep(.nl-input) {
  max-width: 100%;
}

/* Options keep their own width. */
.nl-settings-card :deep(.nl-seg) {
  align-self: flex-start;
}
</style>
