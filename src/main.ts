import './styles/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import { initializeAppearance } from './features/desktop/preferences/appearanceController.ts'

initializeAppearance()

createApp(App).mount('#app')
