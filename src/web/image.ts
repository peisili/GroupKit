// Chosen for even perceptual distance, so neighbouring cars stay easy to tell apart.
const colors = [
  '#a8d8ff', '#d9b8fa', '#ffd29b', '#ffb5bd', '#87c571', '#e29948', '#0dbedf', '#75f3c7',
  '#e687b9', '#8ba6fd', '#d9f28c', '#d5c75b', '#82cfc0', '#daa197', '#fdd1f8', '#c0dbac',
]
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
    // A character at the start of a line can also report a zero-width box at the end of the
    // previous line (Safari does this), so use its last visible box.
    const rect = [...range.getClientRects()].filter(({ width }) => width > 0).at(-1)
    if (!rect) continue
    if (first && rect.top >= first.bottom - 1) {
      flush()
      first = undefined
      line = ''
    }
    first ??= rect
    line += segment
  }
  flush()
}

export const TWO_COLUMN_MIN_ROWS = 26
const TWO_COLUMN_WIDTH = 760
// Stay under iPhone Safari's canvas area limit (about 16.7 million pixels).
const MAX_CANVAS_PIXELS = 16_000_000

function paintRoster(roster: HTMLElement): HTMLCanvasElement {
  const bounds = roster.getBoundingClientRect()
  const scale = Math.min(2, Math.sqrt(MAX_CANVAS_PIXELS / (bounds.width * bounds.height)))
  if (scale < 1) throw new Error('清单太长，无法生成清晰的图片。')
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(bounds.width * scale)
  canvas.height = Math.ceil(bounds.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('此浏览器无法生成图片。')
  // JPEG has no transparency, so always start from an opaque background.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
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
  return canvas
}

// Long rosters are laid out in two columns on an off-screen copy, keeping signup order
// top to bottom in the left column, then the right column.
function twoColumnCopy(roster: HTMLElement) {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:' + TWO_COLUMN_WIDTH + 'px;pointer-events:none'
  const copy = roster.cloneNode(true) as HTMLElement
  copy.classList.add('export-wide')
  const rows = copy.querySelectorAll(':scope > .roster-row')
  const columns = document.createElement('div')
  columns.className = 'roster-columns'
  rows[0].before(columns)
  columns.append(...rows)
  host.append(copy)
  document.body.append(host)
  return { copy, remove: () => host.remove() }
}

export async function renderRosterImage(roster: HTMLElement): Promise<Blob> {
  await document.fonts.ready
  const rowCount = roster.querySelectorAll(':scope > .roster-row').length
  const wide = rowCount >= TWO_COLUMN_MIN_ROWS ? twoColumnCopy(roster) : null
  let canvas: HTMLCanvasElement
  try { canvas = paintRoster(wide?.copy ?? roster) }
  finally { wide?.remove() }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) throw new Error('图片生成失败，请检查清单长度。')
  return blob
}
