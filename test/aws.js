const assert = require('assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { Readable } = require('stream')
const { describe, it } = require('mocha')
const sdk = require('@aws-sdk/client-s3')

function storage (statusCode = 200) {
  const requests = []
  const config = {
    STORAGE: {
      REGION: 'fra1',
      DOMAIN: 'storage.example.test',
      NAME: 'sinfo',
      KEY: 'test',
      SECRET: 'test'
    }
  }

  class S3Client extends sdk.S3Client {
    constructor (options) {
      super({
        ...options,
        maxAttempts: 1,
        requestHandler: {
          async handle (request) {
            requests.push(request)
            return {
              response: {
                statusCode,
                headers: { 'content-type': 'application/pdf' },
                body: Readable.from([Buffer.from(statusCode === 200 ? 'file' : '<Error><Code>AccessDenied</Code></Error>')])
              }
            }
          }
        }
      })
    }
  }

  const filename = path.join(__dirname, '..', 'plugins', 'files', 'aws.js')
  const module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module,
    __dirname: path.dirname(filename),
    Buffer,
    process,
    require: name => {
      if (name === '@aws-sdk/client-s3') return { ...sdk, S3Client }
      if (name === path.join(__dirname, '..', 'config')) return config
      return require(name)
    }
  })
  return { aws: module.exports, requests }
}

describe('S3 storage', function () {
  it('preserves upload paths, public/private ACLs, content and URL', async function () {
    const { aws, requests } = storage()
    const directory = '/root/2026/company/logos'
    const filename = 'logo test.pdf'
    const buffer = Buffer.from('file')
    const result = await aws.upload(directory, buffer, filename, true)
    assert.strictEqual(result, 'https://sinfo.fra1.storage.example.test/root/2026/company/logos/logo test.pdf')
    assert.strictEqual(requests[0].hostname, 'sinfo.fra1.storage.example.test')
    assert.strictEqual(requests[0].path, directory + '/logo%20test.pdf')
    assert.strictEqual(requests[0].method, 'PUT')
    assert.strictEqual(requests[0].headers['x-amz-acl'], 'public-read')
    assert.strictEqual(requests[0].headers['content-type'], 'application/pdf')
    assert.strictEqual(requests[0].headers['content-md5'], 'jH3ZIq1HSU/ALDiOEsAOrA==')
    assert.deepStrictEqual(requests[0].body, buffer)
    await aws.upload('/root/2026/company/contracts', buffer, filename, false)
    assert.strictEqual(requests[1].headers['x-amz-acl'], 'authenticated-read')
  })

  it('downloads files as a Buffer and deletes the same object path', async function () {
    const { aws, requests } = storage()
    const directory = '/root/2026/company/contracts'
    const result = await aws.download(directory, 'file.pdf')
    assert(Buffer.isBuffer(result.Body))
    assert.strictEqual(result.Body.toString(), 'file')
    assert.strictEqual(requests[0].method, 'GET')
    await aws.delete(directory, 'file.pdf')
    assert.strictEqual(requests[1].method, 'DELETE')
    assert.strictEqual(requests[1].path, requests[0].path)
  })

  it('returns null when the storage request fails', async function () {
    const { aws } = storage(403)
    assert.strictEqual(await aws.upload('/root', Buffer.from('file'), 'file.pdf'), null)
    assert.strictEqual(await aws.download('/root', 'file.pdf'), null)
    assert.strictEqual(await aws.delete('/root', 'file.pdf'), null)
  })
})
