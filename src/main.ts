import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { useLanguageStore } from './stores/language'
import { useMentionStyleStore } from './stores/mentionStyle'
import { useThemeStore } from './stores/theme'
import './styles/tokens.css'
import './styles/bundle.css'
import './styles/base.css'
import './components/mentionStyle.css'

const pinia = createPinia()
const app = createApp(App).use(pinia).use(router)
// Apply the saved theme before the first render.
useThemeStore(pinia)
// Apply the saved language before the first render.
useLanguageStore(pinia)
// Apply the saved mention style before the first render.
useMentionStyleStore(pinia)
app.mount('#app')
