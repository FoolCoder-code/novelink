<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'

const props = defineProps<{ startHours: number | null; endHours: number | null; invalid?: boolean }>()

const label = useLabel()

const YEAR_HOURS = 8766
const CAP_HOURS = 100 * YEAR_HOURS
const HALF_TRACK = 45

const span = computed(() => (props.startHours === null || props.endHours === null ? null : props.endHours - props.startHours))

/** Offset of the end mark from the centre, in percent. Log scale, capped at a century. */
const reach = computed(() => {
  if (span.value === null) return 0
  const scale = Math.min(1, Math.log1p(Math.abs(span.value)) / Math.log1p(CAP_HOURS))
  return Math.sign(span.value) * HALF_TRACK * scale
})

const endLeft = computed(() => 50 + reach.value)

const description = computed(() => {
  if (span.value === null) return label('未選範圍', 'no range set')
  const text = label(`${Math.abs(span.value)} 小時`, `${Math.abs(span.value)} hours`)
  return props.invalid ? label(`${text}，結束早於開始`, `${text}, end before start`) : text
})
</script>

<template>
  <div class="range-bar" :class="{ 'is-off': span === null, 'is-invalid': invalid }" role="img" :aria-label="`${label('範圍', 'Range')}: ${description}`">
    <span class="range-bar__track" aria-hidden="true">
      <template v-if="span !== null">
        <span
          class="range-bar__fill"
          :style="{ left: `${Math.min(50, endLeft)}%`, width: `${Math.abs(reach)}%` }"
        />
        <span class="range-bar__mark range-bar__mark--start" :style="{ left: '50%' }" />
        <span class="range-bar__mark range-bar__mark--end" :style="{ left: `${endLeft}%` }" />
      </template>
    </span>
  </div>
</template>

<style scoped>
.range-bar {
  position: relative;
  height: 16px;
  margin: 0 4px;
  pointer-events: none;
}

.range-bar__track {
  position: absolute;
  top: 50%;
  right: 0;
  left: 0;
  height: 6px;
  margin-top: -3px;
  background: var(--surface-0);
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
}

.range-bar.is-off .range-bar__track {
  border-style: dashed;
}

.range-bar__fill {
  position: absolute;
  top: -1px;
  bottom: -1px;
  background: var(--accent);
  border-radius: inherit;
  transition: left var(--dur-snap) var(--ease-out), width var(--dur-snap) var(--ease-out);
}

.range-bar__mark {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  background: var(--accent);
  border: 2px solid var(--surface-2);
  border-radius: var(--radius-full);
  box-shadow: var(--shadow-sm);
  transition: left var(--dur-snap) var(--ease-out);
}

.range-bar__mark--end {
  background: var(--surface-2);
  border-color: var(--accent);
}

/* Invalid: hatched span and square end mark, so the state does not rest on colour. */
.range-bar.is-invalid .range-bar__fill {
  background: repeating-linear-gradient(-45deg, var(--danger) 0 3px, transparent 3px 6px);
}

.range-bar.is-invalid .range-bar__mark {
  background: var(--danger);
}

.range-bar.is-invalid .range-bar__mark--end {
  background: var(--surface-2);
  border-color: var(--danger);
  border-radius: 0;
}
</style>
