import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { useLanguageStore } from './stores/language'
import { useThemeStore } from './stores/theme'
import './styles/tokens.css'
import './styles/fonts.css'
import './styles/bundle.css'
import './styles/base.css'

const pinia = createPinia()
const app = createApp(App).use(pinia).use(router)
// Apply the saved theme before the first render.
useThemeStore(pinia)
// Apply the saved language before the first render.
useLanguageStore(pinia)
app.mount('#app')
