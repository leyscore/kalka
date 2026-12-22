import { ensureDemoDocument } from './ensure.ts'

const force = process.argv.slice(2).includes('--force')
await ensureDemoDocument({ force })
