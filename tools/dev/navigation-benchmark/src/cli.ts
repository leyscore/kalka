import { compareRuns } from './compare.ts'
import { MetricsSchema } from './metrics.ts'
import { readCompareOptions, readRunOptions, USAGE } from './options.ts'
import { readJSON } from './recording.ts'
import { runBenchmark } from './run.ts'

const COMMANDS: Record<string, (argv: string[]) => Promise<unknown>> = {
  run: (argv) => runBenchmark(readRunOptions(argv)),
  async compare(argv) {
    const options = readCompareOptions(argv)
    const [baseline, candidate] = await Promise.all(
      [options.baseline, options.candidate].map((file) => readJSON(MetricsSchema, file))
    )
    const comparison = compareRuns(baseline, candidate)
    if (options.output) await Bun.write(options.output, JSON.stringify(comparison, null, 2))
    return comparison
  }
}

const [command = '', ...argv] = process.argv.slice(2)
if (Object.hasOwn(COMMANDS, command)) {
  console.log(JSON.stringify(await COMMANDS[command](argv), null, 2))
} else {
  console.log(USAGE)
  process.exitCode = command === '' ? 0 : 1
}
