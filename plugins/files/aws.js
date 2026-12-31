const { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3')
const { createHash } = require('crypto')
const path = require('path')
const config = require(path.join(__dirname, '..', '..', 'config'))
const mime = require('mime-types')

async function send (path, command, transform) {
  const s3 = new S3Client({
    endpoint: `https://${config.STORAGE.REGION}.${config.STORAGE.DOMAIN}${path}`,
    // Keep the signing region used by SDK v2 for custom endpoints.
    region: process.env.AWS_REGION || process.env.AMAZON_REGION || 'us-east-1',
    credentials: {
      accessKeyId: config.STORAGE.KEY,
      secretAccessKey: config.STORAGE.SECRET
    },
    // Avoid adding optional checksum headers that S3-compatible storage may not support.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED'
  })

  try {
    const data = await s3.send(command)
    delete data.$metadata
    return transform ? await transform(data) : data
  } catch (err) {
    return null
  } finally {
    s3.destroy()
  }
}

module.exports.download = (path, filename) => {
  return send(path, new GetObjectCommand({
    Bucket: config.STORAGE.NAME,
    Key: filename
  }), async data => ({
    ...data,
    Body: Buffer.from(await data.Body.transformToByteArray())
  }))
}

module.exports.upload = (path, buffer, filename, isPublic) => {
  const md5 = Buffer.isBuffer(buffer) || typeof buffer === 'string'
    ? createHash('md5').update(buffer).digest('base64')
    : undefined

  return send(path, new PutObjectCommand({
    ACL: isPublic ? 'public-read' : 'authenticated-read',
    Body: buffer,
    Bucket: config.STORAGE.NAME,
    Key: filename,
    ContentType: mime.lookup(filename),
    ContentMD5: md5
  }), () => `https://${config.STORAGE.NAME}.${config.STORAGE.REGION}.${config.STORAGE.DOMAIN}${path}/${filename}`)
}

module.exports.delete = (path, filename) => {
  return send(path, new DeleteObjectCommand({
    Bucket: config.STORAGE.NAME,
    Key: filename
  }))
}
