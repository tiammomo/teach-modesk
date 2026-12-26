export const imageTypes = 'image/png,image/jpeg,image/webp'

export async function readImage(file) {
  if (!file || !imageTypes.split(',').includes(file.type)) throw new Error('请选择 PNG、JPEG 或 WebP 图片。')
  if (file.size > 20 * 1024 ** 2) throw new Error('图片超过 20 MiB，请换一张较小的图片。')
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('无法解码图片，请检查文件是否完整。')
  }
  if (bitmap.width * bitmap.height > 32_000_000) {
    bitmap.close()
    throw new Error('图片超过 3200 万像素，请先缩小图片。')
  }
  return bitmap
}

export function drawImage(target, image, maxEdge, flatten = false) {
  const ratio = Math.min(maxEdge / Math.max(image.width, image.height), 1)
  target.width = Math.max(1, Math.round(image.width * ratio))
  target.height = Math.max(1, Math.round(image.height * ratio))
  const ctx = target.getContext('2d')
  if (flatten) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, target.width, target.height)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, target.width, target.height)
  return ctx
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
