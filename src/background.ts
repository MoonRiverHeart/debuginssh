import { BACKGROUND_MAX_DATA_URL } from './features'

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片格式无法识别'))
    image.src = src
  })
}

/**
 * Read a background picture and store a compressed copy, not the original.
 * A 4K photo is scaled to 1920 px on its longest side and encoded as JPEG, so
 * the profile stays inside the browser storage quota and exports quickly.
 */
export async function readBackgroundImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  const source = await fileToDataUrl(file)
  const image = await loadImage(source)
  const maxSide = 1920
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('当前浏览器无法处理图片')
  context.drawImage(image, 0, 0, width, height)
  let quality = 0.86
  let data = canvas.toDataURL('image/jpeg', quality)
  while (data.length > BACKGROUND_MAX_DATA_URL && quality > 0.45) {
    quality -= 0.1
    data = canvas.toDataURL('image/jpeg', quality)
  }
  if (data.length > BACKGROUND_MAX_DATA_URL) {
    const smaller = document.createElement('canvas')
    smaller.width = Math.max(1, Math.round(width * 0.7))
    smaller.height = Math.max(1, Math.round(height * 0.7))
    const ctx = smaller.getContext('2d')
    if (ctx) {
      ctx.drawImage(image, 0, 0, smaller.width, smaller.height)
      data = smaller.toDataURL('image/jpeg', 0.7)
    }
  }
  if (data.length > BACKGROUND_MAX_DATA_URL) throw new Error('图片太大，请换一张更小的图片')
  return data
}
