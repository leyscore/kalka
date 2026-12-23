import { createHead } from '@unhead/vue/client'
import { createApp } from 'vue'

import './app.css'
import { followComponentErrors } from '@/app/diagnostics/component-errors'

import AgentProgressView from './views/AgentProgressView.vue'

// Entry for the desktop app's floating progress (`agent-progress.html`), a small window over
// the others while an agent works. It never boots the editor: the editor sends it the words.
followComponentErrors(createApp(AgentProgressView)).use(createHead()).mount('#app')
