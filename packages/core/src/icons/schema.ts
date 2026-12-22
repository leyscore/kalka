import * as v from 'valibot'

const names = v.array(v.string())

/** `GET /collections`: every set by prefix, keeping only what pickers show. */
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
          /** True for sets drawn in their own colors, which an icon color cannot change. */
          palette: v.boolean(),
          /** Iconify lists retired sets for old links; pickers leave them out. */
          hidden: v.boolean()
        })
      ).entries
    })
  )
)

/** `GET /collection?prefix=…`: the names in one set, loose or by category. */
export const CollectionListJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.partial(
    v.object({ uncategorized: names, categories: v.record(v.string(), names), hidden: names })
  )
)
