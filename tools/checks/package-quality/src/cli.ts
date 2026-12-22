#!/usr/bin/env bun
import { runMain } from 'citty'

import { packageQuality } from './commands.ts'

await runMain(packageQuality)
