// Display supported text encodings while keeping downloads byte-for-byte exact.
// Input is the decoded HTTP entity (after transport/content decompression).
export function decodeBody(buffer, contentType) {
  const mime = contentType.split(';', 1)[0].trim().toLowerCase()
  const binary = () => ({ binary: true, body: buffer.toString('base64') })
  if (/^(?:image\/(?!svg\+xml$)|audio\/|video\/|font\/|multipart\/)/.test(mime) ||
      /^application\/(?:octet-stream|zip|pdf|gzip|wasm|cbor|[\w.-]+\+cbor|protobuf|x-protobuf|msgpack|x-msgpack|x-7z-compressed)$/.test(mime)) {
    return binary()
  }
  const declared = contentType.match(/;\s*charset\s*=\s*["']?([\w.-]+)/i)?.[1]
  const bom = buffer[0] === 255 && buffer[1] === 254 ? 'utf-16le'
    : buffer[0] === 254 && buffer[1] === 255 ? 'utf-16be' : undefined
  try {
    const decoder = new TextDecoder(declared || bom || 'utf-8', { fatal: true })
    const body = decoder.decode(buffer)
    if (body.includes('\0')) return binary()
    if (buffer.equals(Buffer.from(body))) return { binary: false, body }
    return { binary: false, body, rawBase64: buffer.toString('base64') }
  } catch {
    // Unknown or malformed encodings must not be rewritten as replacement characters.
    return binary()
  }
}
