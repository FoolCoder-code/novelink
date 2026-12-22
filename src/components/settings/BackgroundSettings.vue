<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { BG_MODES, type BgMode, GLASS_LEVELS, type GlassLevel, GRAIN_PX, useAppearanceStore } from '@/stores/appearance'

const appearance = useAppearanceStore()
const s = appearance.state
const label = useLabel()
const group = ref<HTMLElement>()

const modeText = computed<Record<BgMode, string>>(() => ({
  none: label('無', 'None'),
  grain: label('顆粒', 'Grain'),
  contour: label('等高線', 'Contour'),
  marble: label('大理石紋', 'Marble'),
}))

const glassText = computed<Record<GlassLevel, string>>(() => ({
  clear: label('通透', 'Clear'),
  mid: label('適中', 'Medium'),
  solid: label('厚實', 'Solid'),
}))

const density = computed({
  get: () => (s.mode === 'none' ? 0 : s.density[s.mode]),
  set: (value: number) => {
    if (s.mode !== 'none') s.density[s.mode] = value
  },
})

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function onKeydown(event: KeyboardEvent, index: number) {
  const step = keys[event.key]
  if (step === undefined) return
  event.preventDefault()
  const next = (index + step + BG_MODES.length) % BG_MODES.length
  s.mode = BG_MODES[next]!
  await nextTick()
  group.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}

const glassGroup = ref<HTMLElement>()

async function onGlassKey(event: KeyboardEvent, index: number) {
  const step = keys[event.key]
  if (step === undefined) return
  event.preventDefault()
  const next = (index + step + GLASS_LEVELS.length) % GLASS_LEVELS.length
  s.glassLevel = GLASS_LEVELS[next]!
  await nextTick()
  glassGroup.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}
</script>

<template>
  <section class="nl-bg" aria-labelledby="settings-background">
    <h2 id="settings-background" class="nl-bg__title">{{ label('背景與玻璃', 'Background and glass') }}</h2>
    <p class="nl-bg__note">{{ label('只影響畫面外觀；不會寫進專案', 'Changes only how the app looks. Nothing is written to a project') }}</p>
    <div ref="group" class="nl-seg nl-bg__modes" role="radiogroup" :aria-label="label('背景', 'Background')">
      <button
        v-for="(mode, index) in BG_MODES"
        :key="mode"
        type="button"
        role="radio"
        class="nl-seg__item"
        :aria-checked="s.mode === mode"
        :tabindex="s.mode === mode ? 0 : -1"
        @click="s.mode = mode"
        @keydown="onKeydown($event, index)"
      >
        {{ modeText[mode] }}
      </button>
    </div>

    <template v-if="s.mode !== 'none'">
      <label class="nl-bg__range">
        <span>{{ label('濃度', 'Density') }}</span>
        <output>{{ density }}%</output>
        <input v-model.number="density" type="range" min="0" max="100" step="1" />
      </label>
      <label v-if="s.mode === 'grain'" class="nl-bg__range">
        <span>{{ label('點大小', 'Dot size') }}</span>
        <output>{{ s.grainPx }}px</output>
        <input v-model.number="s.grainPx" type="range" :min="GRAIN_PX.min" :max="GRAIN_PX.max" step="1" />
      </label>
      <label v-if="s.mode === 'marble'" class="nl-bg__range">
        <span>{{ label('濃淡差距', 'Contrast') }}</span>
        <output>{{ s.marbleContrast }}%</output>
        <input v-model.number="s.marbleContrast" type="range" min="0" max="100" step="1" />
      </label>
      <div v-if="s.mode === 'contour'" class="nl-switch">
        <label for="bg-spotlight" class="nl-bg__label">{{ label('聚光燈', 'Spotlight') }}</label>
        <button id="bg-spotlight" type="button" role="switch" class="nl-switch__track" :aria-checked="s.spotlight" @click="s.spotlight = !s.spotlight" />
      </div>
      <div class="nl-switch">
        <label for="bg-animate" class="nl-bg__label">{{ label('動態', 'Motion') }}</label>
        <button id="bg-animate" type="button" role="switch" class="nl-switch__track" :aria-checked="s.animate" @click="s.animate = !s.animate" />
      </div>
    </template>

    <div class="nl-bg__field">
      <span id="bg-glass-level" class="nl-bg__label">{{ label('玻璃等級', 'Glass level') }}</span>
      <div ref="glassGroup" class="nl-seg" role="radiogroup" aria-labelledby="bg-glass-level">
        <button
          v-for="(level, index) in GLASS_LEVELS"
          :key="level"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="s.glassLevel === level"
          :tabindex="s.glassLevel === level ? 0 : -1"
          @click="s.glassLevel = level"
          @keydown="onGlassKey($event, index)"
        >
          {{ glassText[level] }}
        </button>
      </div>
    </div>
    <div class="nl-switch">
      <label for="bg-highlight" class="nl-bg__label">{{ label('玻璃高光', 'Glass highlight') }}</label>
      <button id="bg-highlight" type="button" role="switch" class="nl-switch__track" :aria-checked="s.glassHighlight" @click="s.glassHighlight = !s.glassHighlight" />
    </div>
    <div class="nl-switch">
      <label for="bg-shadow" class="nl-bg__label">{{ label('層疊陰影', 'Layered shadow') }}</label>
      <button id="bg-shadow" type="button" role="switch" class="nl-switch__track" :aria-checked="s.layeredShadow" @click="s.layeredShadow = !s.layeredShadow" />
    </div>
  </section>
</template>

<style scoped>
.nl-bg {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 32px;
}

.nl-bg__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-bg__field {
  display: flex;
  align-items: center;
  gap: 16px;
}

.nl-bg__note {
  margin: 0;
  font-size: 13px;
  color: var(--ink-muted);
}

.nl-bg__modes {
  align-self: flex-start;
}

.nl-bg__label {
  color: var(--ink);
  cursor: pointer;
}

.nl-bg__range {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 8px;
  max-width: 280px;
  color: var(--ink-muted);
  font-size: 13px;
}

.nl-bg__range output {
  font-family: var(--font-mono);
  font-size: 11px;
}

.nl-bg__range input {
  grid-column: 1 / -1;
  accent-color: var(--accent);
}
</style>
