import { describe, expect, test } from 'bun:test'

import { endpointURL, regionOfEndpoint } from '@/app/integrations/storage/s3/region'

describe('the region of an endpoint', () => {
  test.each([
    ['https://s3.eu-central-003.backblazeb2.com', 'eu-central-003'],
    ['s3.us-west-004.backblazeb2.com', 'us-west-004'],
    ['https://s3.eu-west-1.amazonaws.com/', 'eu-west-1'],
    ['https://s3-us-east-1.amazonaws.com', 'us-east-1'],
    ['https://designs.s3.eu-west-3.amazonaws.com', 'eu-west-3'],
    ['https://s3.dualstack.eu-west-1.amazonaws.com', 'us-east-1'],
    ['https://abc123.r2.cloudflarestorage.com', 'auto'],
    ['https://minio.example.com', 'us-east-1'],
    ['   ', 'us-east-1']
  ])('%s is in %s', (endpoint, region) => {
    expect(regionOfEndpoint(endpoint)).toBe(region)
  })
})

test('an endpoint is taken as people type it', () => {
  expect(endpointURL(' minio.example.com// ')).toBe('https://minio.example.com')
  expect(endpointURL('http://localhost:9000')).toBe('http://localhost:9000')
  expect(() => endpointURL('  ')).toThrow('S3 endpoint is required')
})
