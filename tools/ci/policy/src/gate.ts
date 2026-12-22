import { required } from './environment.ts'
import { gateErrors, type Job } from './jobs.ts'

// Whatever GitHub writes here that is not a list of successful jobs ends as an error.
const jobs: Record<string, Job> = JSON.parse(required('CI_NEEDS').CI_NEEDS)
const errors = gateErrors(jobs)
if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log('All checks required for this change succeeded')
