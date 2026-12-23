// Usage counts: only numbers leave the device, and each chain counts once per browser.
export interface ArrangementCounts { people: number; claims: number; cars: number; full: number }
const offKey = 'groupkit-stats-off'
const seenKey = 'groupkit-stats-seen'

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
function seen(): string[] {
  try { return JSON.parse(read(seenKey) ?? '[]') } catch { return [] }
}
function fingerprint(text: string) {
  let hash = 0x811c9dc5
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193)
  return (hash >>> 0).toString(36) + '-' + text.length
}

// Opening the site with ?stats=off keeps this browser out of the counts. ?stats=on undoes it.
// The parameter is removed from the address so that a forwarded link does not carry it.
export function applyStatsChoice() {
  const url = new URL(location.href)
  const choice = url.searchParams.get('stats')
  if (choice !== 'on' && choice !== 'off') return ''
  try {
    if (choice === 'off') localStorage.setItem(offKey, '1')
    else localStorage.removeItem(offKey)
  } catch { return '' }
  url.searchParams.delete('stats')
  history.replaceState(null, '', url)
  return choice === 'off' ? '此浏览器不计入排车次数' : '此浏览器计入排车次数'
}

export async function countArrangement(raw: string, counts: ArrangementCounts) {
  const id = fingerprint(raw.replace(/\s+/gu, ' ').trim())
  if (read(offKey) || seen().includes(id)) return
  try {
    const response = await fetch('./api/arrange', { method: 'POST', body: JSON.stringify(counts), keepalive: true })
    if (response.ok) localStorage.setItem(seenKey, JSON.stringify([id, ...seen()].slice(0, 100)))
  } catch { /* Counting never affects arranging. */ }
}
