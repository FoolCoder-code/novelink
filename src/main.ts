import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { useAppearanceStore } from './stores/appearance'
import { useDensityStore } from './stores/density'
import { useDateFormatStore } from './stores/dateFormat'
import { useEditorDefaultsStore } from './stores/editorDefaults'
import { useEditorFontSizeStore } from './stores/editorFontSize'
import { useFontSizeStore } from './stores/fontSize'
import { useLanguageStore } from './stores/language'
import { useMentionStyleStore } from './stores/mentionStyle'
import { useThemeStore } from './stores/theme'
import './styles/tokens.css'
import './styles/fonts.css'
import './styles/bundle.css'
import './styles/glass.css'
import './styles/base.css'

async function start() {
  // Dev-only visual harness: on in a browser with no Tauri runtime, or by `?mock`. Stripped from production builds.
  if (import.meta.env.DEV) {
    const { installDevMock } = await import('./dev/mock/install')
    const inBrowser = !('__TAURI_INTERNALS__' in window)
    installDevMock(inBrowser ? `?mock&${location.search.slice(1)}` : location.search)
  }
  const pinia = createPinia()
  const app = createApp(App).use(pinia).use(router)
  // Apply the saved theme before the first render.
  useThemeStore(pinia)
  // Apply the saved language before the first render.
  useLanguageStore(pinia)
  // Apply the saved mention style before the first render.
  useMentionStyleStore(pinia)
  // Apply the saved density before the first render.
  useDensityStore(pinia)
  // Apply the saved font scale before the first render.
  useFontSizeStore(pinia)
  // Apply the saved background and glass effects before the first render.
  useAppearanceStore(pinia)
  // Apply the saved editor font size before the first render.
  useEditorFontSizeStore(pinia)
  // Dates follow the saved format; until it loads they use the default.
  void useDateFormatStore(pinia).load()
  // The editor's line height, indent and spell check. Until they load the editor uses the defaults.
  void useEditorDefaultsStore(pinia).load()
  app.mount('#app')
}

void start()
