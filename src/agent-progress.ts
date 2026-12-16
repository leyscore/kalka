import { createHead } from '@unhead/vue/client'
import { createApp } from 'vue'

import './app.css'
import { recordRuntimeError } from '@/app/diagnostics'

import AgentProgressView from './views/AgentProgressView.vue'

// Entry for the desktop app's floating progress (`agent-progress.html`), a small window over
// the others while an agent works. It never boots the editor: the editor sends it the words.
const app = createApp(AgentProgressView)
app.config.errorHandler = (error, _instance, info) => {
  recordRuntimeError(error, 'vue', info)
  console.error(error)
}
app.use(createHead()).mount('#app')
