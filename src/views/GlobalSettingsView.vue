<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import DefaultPaths from '@/components/settings/DefaultPaths.vue'
import LanguageSwitch from '@/components/settings/LanguageSwitch.vue'
import ThemeSwitch from '@/components/settings/ThemeSwitch.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()

function toggleInspector() {
  return settings.setInspectorPersistent(!settings.inspectorPersistent)
}
</script>

<template>
  <section class="nl-settings">
    <h1 class="nl-settings__title">{{ label('全域設定', 'Global settings') }}</h1>
    <section class="nl-settings__section" aria-labelledby="settings-layout">
      <h2 id="settings-layout" class="nl-settings__heading">{{ label('版面', 'Layout') }}</h2>
      <div class="nl-switch">
        <InfoTip :text="label('關閉時，右側面板只在有內容時顯示', 'Shown only when it has content')" />
        <label for="inspector-persistent" class="nl-settings__label">
          {{ label('右側面板常駐', 'Keep the right panel visible') }}
        </label>
        <button
          id="inspector-persistent"
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-checked="settings.inspectorPersistent"
          @click="toggleInspector"
        />
      </div>
    </section>
    <ThemeSwitch />
    <LanguageSwitch />
    <DefaultPaths />
  </section>
</template>

<style scoped>
.nl-settings {
  box-sizing: border-box;
  max-width: 640px;
  padding: 24px;
}

.nl-settings__title {
  margin: 0 0 24px;
  font-size: 22px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings__heading {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings__label {
  color: var(--ink);
  cursor: pointer;
}
</style>
