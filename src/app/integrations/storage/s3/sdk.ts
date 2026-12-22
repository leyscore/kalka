import { S3Client } from '@aws-sdk/client-s3'
import { FetchHttpHandler } from '@smithy/fetch-http-handler'

import type { S3Address } from './bucket'
import type { storageFetch } from './fetch'
import { endpointURL, regionOfEndpoint } from './region'

export {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  paginateListObjectsV2,
  PutObjectCommand,
  S3ServiceException
} from '@aws-sdk/client-s3'

/** A client for any service that speaks S3, not only Amazon's. */
export function createS3Client(address: S3Address, send: typeof storageFetch): S3Client {
  const { endpoint, region, accessKeyId, secretAccessKey } = address
  return new S3Client({
    credentials: { accessKeyId, secretAccessKey },
    endpoint: endpointURL(endpoint),
    region: region?.trim() || regionOfEndpoint(endpoint),
    // Every service answers at endpoint/bucket/key; few answer at bucket.endpoint/key.
    forcePathStyle: true,
    // Several services refuse the checksums the SDK otherwise adds to each request.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    // A request is given up on its own; trying again would only make people wait for as long.
    maxAttempts: 1,
    requestHandler: new FetchHttpHandler({
      // Bun's `fetch` type has properties a plain function lacks.
      customFetch: Object.assign(send.bind(null), fetch),
      // A bucket that allows any site cannot be sent cookies.
      credentials: 'omit',
      // A document is saved under one address for good, and the browser would keep a range
      // answered with 200 as the whole of it.
      cache: 'no-store'
    })
  })
}
