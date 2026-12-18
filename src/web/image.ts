const colors = ['#a8d8ff', '#d9b8fa', '#ffd29b', '#ffb5bd', '#aebdff', '#ffd982', '#f5aee0', '#94def2']
export const inventoryColor = '#bce5b5'
export function carColor(car: number) { return colors[car % colors.length] }

const numerals = new Intl.NumberFormat('zh-CN-u-nu-hanidec', { useGrouping: false })
export function carLabel(car: number) {
  const digits = [...numerals.format(car + 1)]
  let label = ''
  for (const [index, digit] of digits.entries()) {
    if (digit === '〇') {
      if (digits.slice(index + 1).some((n) => n !== '〇') && !label.endsWith('零')) label += '零'
      continue
    }
    if (!(digits.length === 2 && index === 0 && digit === '一')) label += digit
    label += ['', '十', '百', '千'][digits.length - index - 1]
  }
  return label + '车'
}

// Reuse the browser's actual line breaks, including wrapped names and emoji.
function paintText(ctx: CanvasRenderingContext2D, node: Text, style: CSSStyleDeclaration) {
  if (!node.data.trim()) return
  ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
  ctx.fillStyle = style.color
  const metrics = ctx.measureText(node.data)
  const baselineOffset = (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
  const range = document.createRange()
  const segments = new Intl.Segmenter('zh', { granularity: 'grapheme' })
  let line = ''
  let first: DOMRect | undefined
  function flush() {
    if (first) ctx.fillText(line, first.left, first.top + first.height / 2 + baselineOffset)
  }
  for (const { segment, index } of segments.segment(node.data)) {
    range.setStart(node, index)
    range.setEnd(node, index + segment.length)
    const rect = range.getBoundingClientRect()
    if (first && rect.top >= first.bottom) {
      flush()
      first = undefined
      line = ''
    }
    if (!rect.width) continue
    first ??= rect
    line += segment
  }
  flush()
}

export async function exportImage(roster: HTMLElement) {
  await document.fonts.ready
  const bounds = roster.getBoundingClientRect()
  const canvas = document.createElement('canvas')
  const scale = 2
  canvas.width = Math.ceil(bounds.width * scale)
  canvas.height = Math.ceil(bounds.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('此浏览器无法生成图片。')
  ctx.fillStyle = getComputedStyle(roster).backgroundColor
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.translate(-bounds.left, -bounds.top)
  ctx.textBaseline = 'alphabetic'

  // Only paint the roster's text, swatches and highlights, omitting the card frame.
  for (const element of roster.querySelectorAll('*')) {
    const style = getComputedStyle(element)
    const rect = element.getBoundingClientRect()
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      ctx.fillStyle = style.backgroundColor
      ctx.beginPath()
      ctx.roundRect(rect.left, rect.top, rect.width, rect.height, parseFloat(style.borderTopLeftRadius))
      ctx.fill()
    }
    for (const node of element.childNodes) {
      if (node instanceof Text) paintText(ctx, node, style)
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('图片生成失败，请检查清单长度。')
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'GroupKit.png'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
