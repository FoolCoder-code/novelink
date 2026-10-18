<script setup lang="ts">
import { useLabel } from '@/i18n/label'

defineProps<{
  title: string
  subtitle?: string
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
      <p v-if="subtitle" class="nl-settings-card__subtitle">{{ subtitle }}</p>
    </div>
    <slot />
    <p v-if="notActive" class="nl-settings-card__note">{{ label('尚未啟用', 'Not active yet') }}</p>
  </section>
</template>

<style scoped>
.nl-settings-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 16px;
  background: var(--surface-2);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}

.nl-settings-card__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nl-settings-card__title {
  margin: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings-card__subtitle {
  margin: 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}

.nl-settings-card__note {
  margin: 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}
</style>
