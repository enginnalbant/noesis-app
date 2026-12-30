import './styles/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import { bootstrapPreferences } from './features/desktop/preferences/usePreferencesStore.ts'

bootstrapPreferences()

createApp(App).mount('#app')
