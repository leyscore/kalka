import * as v from 'valibot'

const names = v.array(v.string())

/** The answer to `GET /collections`, cut down to what Kalka uses. */
export const CollectionsJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.record(
    v.string(),
    v.object({
      name: v.string(),
      total: v.number(),
      ...v.partial(
        v.object({
          category: v.string(),
          license: v.object({ title: v.string() }),
          /** Multicolored sets, such as emoji, ignore the color people choose. */
          palette: v.boolean(),
          /** Set for collections that no longer change and that Kalka does not offer. */
          hidden: v.boolean()
        })
      ).entries
    })
  )
)

/**
 * The answer to `GET /collection`. Icon names are in one list, in lists by category, or in both.
 */
export const CollectionListJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.partial(
    v.object({ uncategorized: names, categories: v.record(v.string(), names), hidden: names })
  )
)
