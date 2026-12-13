const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
} = require('@aws-sdk/client-s3');

function validateEndpoint(value) {
  let endpoint;
  try {
    endpoint = new URL(value);
  } catch {
    throw new Error('Content Studio S3 endpoint is invalid');
  }

  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new Error('Content Studio S3 endpoint must use HTTP or HTTPS');
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Content Studio S3 endpoint cannot include credentials, query, or fragment');
  }
  if (endpoint.pathname !== '/') {
    throw new Error('Content Studio S3 endpoint cannot include a path');
  }

  const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (endpoint.protocol === 'http:' && !loopbackHosts.has(endpoint.hostname)) {
    throw new Error('Content Studio S3 endpoint must use HTTPS outside loopback');
  }
  return endpoint.toString();
}

function createContentStudioObjects(env = process.env) {
  const endpoint = validateEndpoint(env.CONTENT_STUDIO_S3_ENDPOINT);
  const accessKeyId = env.CONTENT_STUDIO_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.CONTENT_STUDIO_S3_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('Content Studio private S3 configuration is incomplete');
  }

  const client = new S3Client({
    endpoint,
    region: env.CONTENT_STUDIO_S3_REGION || 'garage',
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const bucket = env.CONTENT_STUDIO_S3_BUCKET || 'office-content-studio';

  function send(Command, key, fields = {}, abortSignal) {
    return client.send(
      new Command({ Bucket: bucket, Key: key, ...fields }),
      { abortSignal },
    );
  }

  return {
    put(key, body, { contentType, contentLength, signal }) {
      return send(PutObjectCommand, key, {
        Body: body,
        ContentType: contentType,
        ContentLength: contentLength,
      }, signal);
    },
    get(key, { range, signal } = {}) {
      return send(GetObjectCommand, key, { Range: range }, signal);
    },
    head(key, { signal } = {}) {
      return send(HeadObjectCommand, key, {}, signal);
    },
    remove(key, { signal } = {}) {
      return send(DeleteObjectCommand, key, {}, signal);
    },
    beginMultipart(key, contentType) {
      return send(CreateMultipartUploadCommand, key, { ContentType: contentType });
    },
    uploadPart(key, uploadId, part, body, length, signal) {
      return send(UploadPartCommand, key, {
        UploadId: uploadId, PartNumber: part, Body: body, ContentLength: length,
      }, signal);
    },
    completeMultipart(key, uploadId, parts) {
      return send(CompleteMultipartUploadCommand, key, {
        UploadId: uploadId, MultipartUpload: { Parts: parts },
      });
    },
    abortMultipart(key, uploadId) {
      return send(AbortMultipartUploadCommand, key, { UploadId: uploadId });
    },
  };
}

module.exports = { createContentStudioObjects };

// Use the same private transport with a separately provisioned bucket and key.
module.exports.createCallRecordingObjects = (env = process.env) => createContentStudioObjects({
  CONTENT_STUDIO_S3_ENDPOINT: env.CALL_RECORDINGS_S3_ENDPOINT || env.CONTENT_STUDIO_S3_ENDPOINT,
  CONTENT_STUDIO_S3_REGION: env.CALL_RECORDINGS_S3_REGION || env.CONTENT_STUDIO_S3_REGION,
  CONTENT_STUDIO_S3_BUCKET: env.CALL_RECORDINGS_S3_BUCKET || 'office-call-recordings',
  CONTENT_STUDIO_S3_ACCESS_KEY_ID: env.CALL_RECORDINGS_S3_ACCESS_KEY_ID,
  CONTENT_STUDIO_S3_SECRET_ACCESS_KEY: env.CALL_RECORDINGS_S3_SECRET_ACCESS_KEY,
});
