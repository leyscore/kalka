# Setup of a job

Every workflow that needs the repository's packages starts with this action. It installs the version of Bun that `package.json` names, fetches the LFS files if asked, and runs `bun install`.

| Input                | What it does                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lfs`, `lfs-include` | Fetch the files kept in Git LFS, all of them or those that match. They are cached by what their pointers say, because GitHub counts their downloads |
| `install-args`       | The arguments of `bun install`, `--frozen-lockfile` by default                                                                                      |
| `cache-scope`        | Gives a group of workflows a cache of its own                                                                                                       |
| `cache-save`         | `'false'` reads the cache and never writes it, for the second of two jobs with the same key                                                         |

Only the packages Bun downloaded are cached, never `node_modules`, and the install always runs: a cache changes how long a job takes, not what it gets. The cache is saved right after the install, so that a build that fails later still leaves it. Its name holds the system, the processor and `bun.lock`; when the lockfile changed, the latest cache of the same system is a start.

GitHub lets a branch or a tag read its own caches and those of the default branch. The build of a new tag therefore only finds what the default branch left.
