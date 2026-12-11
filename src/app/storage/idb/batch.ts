/** A cursor over rows from the one used longest ago, as an index on their last use opens it. */
interface OldestCursor {
  delete(): Promise<void>
  continue(): Promise<OldestCursor | null>
}

/** Deletes the first `count` rows a cursor reaches, inside the transaction that opened it. */
export async function deleteFromCursor(cursor: OldestCursor | null, count: number): Promise<void> {
  let at = cursor
  for (let left = count; at && left > 0; left--) {
    await at.delete()
    at = await at.continue()
  }
}

/**
 * A read by key that serves every key asked for in the same turn with one call of `readAll`,
 * which answers in the order of its keys: a page that opens asks for hundreds at once, and one
 * transaction reads them all. A batch that fails answers null for each key.
 */
export function batchedRead<Value>(
  readAll: (keys: string[]) => Promise<(Value | null)[]>
): (key: string) => Promise<Value | null> {
  let pending: { key: string; resolve: (value: Value | null) => void }[] = []
  async function flush(): Promise<void> {
    const batch = pending
    pending = []
    const values = await readAll(batch.map(({ key }) => key)).catch(() => null)
    for (const [index, { resolve }] of batch.entries()) resolve(values?.[index] ?? null)
  }
  return (key) =>
    new Promise((resolve) => {
      if (pending.length === 0) setTimeout(() => void flush(), 0)
      pending.push({ key, resolve })
    })
}
