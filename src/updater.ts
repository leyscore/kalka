import { createHead } from '@unhead/vue/client'
import { createApp } from 'vue'

import './app.css'
import { recordRuntimeError } from '@/app/diagnostics'

import UpdaterView from './views/UpdaterView.vue'

// Starts the updater window only. No support check here, since the editor window did one.
const app = createApp(UpdaterView)
app.config.errorHandler = (error, _instance, info) => {
  recordRuntimeError(error, 'vue', info)
  console.error(error)
}
app.use(createHead()).mount('#app')
