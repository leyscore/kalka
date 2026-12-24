import { ofetch, type FetchOptions } from 'ofetch'

export type PhotoOrientation = 'landscape' | 'portrait' | 'square'

export interface PhotoSearch {
  perPage: number
  orientation: PhotoOrientation
  /** The longest side the photo will fill, so a small layer gets a small file. */
  targetDim: number
}

/** Whose photo it is, and what tells it apart at the service. */
interface PhotoCredits {
  photographer: string
  sourceId: string
}

export interface StockPhotoResult extends PhotoCredits, Record<'width' | 'height', number> {
  /** Where to download the photo, at a size that suits the search. */
  url: string
}

export interface StockPhotoProvider {
  name: string
  search: (query: string, options: PhotoSearch) => Promise<StockPhotoResult[]>
}

const registered = new Map<string, StockPhotoProvider>()
let active: string | null = null

/** Offers a provider under its name; the first one registered is used until another is chosen. */
export function registerStockPhotoProvider(provider: StockPhotoProvider): void {
  registered.set(provider.name, provider)
  active ||= provider.name
}

export function setActiveStockPhotoProvider(name: string | null): void {
  active = name
}

export const getStockPhotoProviders = (): string[] => Array.from(registered.keys())

export const getActiveProvider = (): StockPhotoProvider | null =>
  (active && registered.get(active)) || null

/** A key, or how to read it from where the host keeps secrets, which happens at each search. */
type Credential = string | null | (() => Promise<string | null>)

interface PhotoService<Answer> {
  name: string
  /** What messages call it, and its key. */
  label: string
  keyLabel: string
  endpoint: string
  headers: (key: string) => Record<string, string>
  orientations?: Partial<Record<PhotoOrientation, string>>
  photos: (answer: Answer, targetDim: number) => StockPhotoResult[]
}

/** A provider that searches a service over HTTP, and the way to give it its key. */
function photoService<Answer>(service: PhotoService<Answer>) {
  let credential: Credential = null
  const provider: StockPhotoProvider = {
    name: service.name,
    async search(query, { perPage, orientation, targetDim }) {
      const key = typeof credential === 'function' ? await credential() : credential
      if (!key) throw new Error(`${service.keyLabel} not configured`)
      const request: FetchOptions<'json'> = {
        headers: service.headers(key),
        query: {
          query,
          per_page: perPage,
          orientation: service.orientations?.[orientation] ?? orientation
        },
        // The model hears about a failure and decides; retrying would only spend the quota.
        retry: 0,
        ignoreResponseError: true
      }
      const { ok, status, _data: answer } = await ofetch.raw<Answer>(service.endpoint, request)
      if (!ok || !answer) throw new Error(`${service.label} ${status}`)
      return service.photos(answer, targetDim)
    }
  }
  return {
    provider,
    setCredential(next: Credential): void {
      credential = next
      if (next) registerStockPhotoProvider(provider)
    }
  }
}

/** The first size large enough for `targetDim`, from `[largest side it suits, URL]` pairs. */
const fitting = (targetDim: number, sizes: Array<[upTo: number, url: string]>, full: string) =>
  sizes.find(([upTo]) => targetDim <= upTo)?.[1] ?? full

interface PexelsAnswer {
  photos: Array<{
    id: number
    width: number
    height: number
    photographer: string
    src: Record<'small' | 'medium' | 'large' | 'large2x' | 'original', string>
  }>
}

const pexels = photoService<PexelsAnswer>({
  name: 'pexels',
  label: 'Pexels',
  keyLabel: 'Pexels API key',
  endpoint: 'https://api.pexels.com/v1/search',
  headers: (key) => ({ Authorization: key }),
  photos: (answer, targetDim) =>
    answer.photos.map(({ id, src, width, height, photographer }) => ({
      url: fitting(
        targetDim,
        [
          [200, src.small],
          [400, src.medium],
          [800, src.large],
          [1600, src.large2x]
        ],
        src.original
      ),
      width,
      height,
      photographer,
      sourceId: String(id)
    }))
})

interface UnsplashAnswer {
  results: Array<{
    id: string
    width: number
    height: number
    urls: { regular: string }
    user: { name: string }
  }>
}

const unsplash = photoService<UnsplashAnswer>({
  name: 'unsplash',
  label: 'Unsplash',
  keyLabel: 'Unsplash access key',
  endpoint: 'https://api.unsplash.com/search/photos',
  headers: (key) => ({ Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' }),
  orientations: { square: 'squarish' },
  // `regular` is 1080 px wide: sharp in most layers without the weight of the full photo.
  photos: ({ results }) =>
    results.map(({ id, urls, user, width, height }) => ({
      url: urls.regular,
      width,
      height,
      photographer: user.name,
      sourceId: id
    }))
})

/** Pexels becomes the provider in use as soon as it has a key. */
export function setPexelsAPIKey(key: Credential): void {
  pexels.setCredential(key)
  if (key) setActiveStockPhotoProvider(pexels.provider.name)
}

export const setUnsplashAccessKey = (key: Credential): void => unsplash.setCredential(key)
