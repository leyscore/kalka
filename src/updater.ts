import { createHead } from '@unhead/vue/client'
import { createApp } from 'vue'

import './app.css'
import { followComponentErrors } from '@/app/diagnostics/component-errors'

import UpdaterView from './views/UpdaterView.vue'

// Starts the updater window only. No support check here, since the editor window did one.
followComponentErrors(createApp(UpdaterView)).use(createHead()).mount('#app')
