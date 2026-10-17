import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { useThemeStore } from './stores/theme'
import './styles/tokens.css'
import './styles/bundle.css'
import './styles/base.css'

const pinia = createPinia()
const app = createApp(App).use(pinia).use(router)
// Apply the saved theme before the first render.
useThemeStore(pinia)
app.mount('#app')
