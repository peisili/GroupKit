<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { arrange } from '../core/optimizer'
import { parseChain } from '../core/parser'
import { analyzeDemand } from '../core/statistics'
import { DEFAULT_POSITIONS } from '../core/types'
import type { Car, ManualSeat, Temperature } from '../core/types'
import { validateArrangement } from '../core/validator'
import { renderRosterImage, carColor, carLabel } from './image'
import { applyStatsChoice, countArrangement } from './stats'
import sample from '../../examples/sample.txt?raw'

const ruleText = `1. 优先齐车，尽量让更多位置上车；尾车不一定成行，满车的位置优先按规则分配，尾车用剩余认领补位。
2. 带冷位优先，具体冷热位根据当次接龙情况决定。
3. 带位优先不等于包下所有热位：带位者每轮最多分到一个，分完一轮再下一轮。剩余热位按接龙顺序分，靠前的先拿完。
4. 带的冷位越多越优先，可带、可多带实际补上的冷位也算。
5. 同等条件下，接龙靠前的优先。
6. 多位认领尽量同车，排不下会分到不同车。愿意多带一个位置请标注「可带」，愿意补满一辆车请标注「可多带」。`

interface Draft {
  manualSeats?: ManualSeat[]
  raw: string
  positionText: string
  carCount: number | null
  temperatures: Record<string, Temperature>
  cars: Car[] | null
  locks: string[]
}
const key = 'groupkit-v2'
const initial: Draft = { raw: '', positionText: DEFAULT_POSITIONS.join(''), carCount: null, temperatures: {}, cars: null, locks: [] }
// Results saved with the retired 带6优先 option followed other rules, so keep the chain and arrange it again.
function retireSix(item: Draft & { prioritizeSix?: boolean; inventorySix?: unknown }) {
  const { prioritizeSix, inventorySix: _, ...rest } = item
  return prioritizeSix ? { ...rest, cars: null, locks: [], manualSeats: [] } : rest
}
function restore() {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const data = JSON.parse(raw, (name, value) =>
      name === 'explanation' || name === 'searchStats' ? undefined : value) as { draft: Draft; history: Draft[] }
    data.draft = retireSix(data.draft)
    data.history = data.history.map(retireSix)
    if (/"(?:explanation|searchStats|prioritizeSix|inventorySix)"/u.test(raw)) {
      try { localStorage.setItem(key, JSON.stringify(data)) } catch { /* Keep the restored draft in memory. */ }
    }
    return data
  } catch { return null }
}
const saved = restore()
const draft = ref<Draft>(saved?.draft ?? clone(initial))
const history = ref<Draft[]>(saved?.history ?? [])
const undoStack = ref<Pick<Draft, 'cars' | 'locks' | 'manualSeats'>[]>([])
const message = ref(applyStatsChoice())
const selected = ref<{ car: number; position: string } | null>(null)
const busy = ref(false)
const fixed = computed({
  get: () => draft.value.carCount !== null,
  set: (value) => { draft.value.carCount = value ? 1 : null },
})
const positions = computed(() => {
  const value = draft.value.positionText.trim()
  return /^[0-9]+$/u.test(value) ? [...value] : value.split(/[,，、\s]+/u).filter(Boolean)
})
const settings = computed(() => ({
  positions: positions.value,
  carCount: draft.value.carCount ?? undefined,
  temperatures: draft.value.temperatures,
}))
const preview = computed(() => {
  try { return { parsed: parseChain(draft.value.raw, positions.value), error: '' } }
  catch (error) { return { parsed: null, error: (error as Error).message } }
})
const people = computed(() => preview.value.parsed?.participants ?? [])
const demand = computed(() => {
  try { return analyzeDemand(people.value, settings.value, draft.value.cars?.length) }
  catch { return null }
})
const manualSeats = computed(() => draft.value.manualSeats ?? [])
const validation = computed(() => draft.value.cars && validateArrangement(
  people.value, settings.value, draft.value.cars, undefined, manualSeats.value,
))
const temperatureLabels: Record<Temperature, string> = { hot: '热位🔥', cold: '冷位🧊', balanced: '均衡🟰' }
// The roster colors either 已排上 / 尾车 or every car. The per-car panel always uses car colors.
const colorKey = 'groupkit-roster-color'
function savedColor() {
  try { return localStorage.getItem(colorKey) === 'car' ? 'car' : 'status' } catch { return 'status' }
}
const rosterColor = ref<'status' | 'car'>(savedColor())
watch(rosterColor, (value) => {
  try { localStorage.setItem(colorKey, value) } catch { /* The choice still applies until the page closes. */ }
})
const statusStyles = [{ label: '已排上', color: carColor(0) }, { label: '尾车', color: carColor(2) }]
function colorGroup(car: number) {
  return rosterColor.value === 'car' ? car : validation.value?.summary.details[car]?.full ? 0 : 1
}
function groupColor(group: number) { return rosterColor.value === 'car' ? carColor(group) : statusStyles[group].color }
function groupLabel(group: number) { return rosterColor.value === 'car' ? carLabel(group) : statusStyles[group].label }
// The one color group shared by every cell, if there is one.
function sharedGroup(cells: { car?: number }[]) {
  const groups = new Set(cells.map(({ car }) => car === undefined ? undefined : colorGroup(car)))
  return groups.size === 1 ? [...groups][0] : undefined
}
const roster = ref<HTMLElement | null>(null)
const rosterTitle = computed(() => preview.value.parsed?.title || '接龙排车')
const rows = computed(() => people.value.map((person) => {
  const placed = (draft.value.cars ?? []).flatMap(({ assignments }, car) =>
    assignments.filter((assignment) => assignment.participantId === person.id).map((assignment) => ({ ...assignment, car })))
  const rawClaim = person.originalClaim.split(/可(?:拆|多?带)|[（(]/u)[0]
  const originalDigits = rawClaim.match(rawClaim.startsWith('[') ? /[0-9０-９]+/gu : /[0-9０-９]/gu) ?? []
  const claims = person.positions.map((position, claimIndex) => ({
    position, label: originalDigits[claimIndex] ?? position,
    car: placed.find((assignment) => assignment.claimIndex === claimIndex)?.car,
    extra: false,
  }))
  const cells = [...claims, ...placed.filter(({ claimIndex }) => claimIndex === null)
    .map(({ position, car }) => ({ position, label: position + '补', car, extra: true }))]
  const unassigned = cells.every((cell) => cell.car === undefined)
  const suffix = person.originalClaim.slice(rawClaim.length).trim()
  return { person: { id: person.id, sequence: person.sequence, nickname: person.nickname }, cells, solid: sharedGroup(cells), unassigned, suffix }
}).concat(manualRows.value))
// Names typed into empty seats follow the signup list, numbered on from the last sequence and merged by name.
const manualRows = computed(() => {
  const numbers = people.value.map(({ sequence }) => parseInt(sequence.normalize('NFKC'), 10)).filter(Number.isFinite)
  let next = (numbers.length ? Math.max(...numbers) : people.value.length) + 1
  const order = (seat: ManualSeat) => seat.car * positions.value.length + positions.value.indexOf(seat.position)
  const byName = new Map<string, ManualSeat[]>()
  for (const seat of [...manualSeats.value].sort((a, b) => order(a) - order(b))) {
    const name = seat.name.trim()
    byName.set(name, [...byName.get(name) ?? [], seat])
  }
  return [...byName].map(([nickname, seats]) => {
    const cells = seats.map(({ car, position }) => ({ position, label: position, car: car as number | undefined, extra: false }))
    return { person: { id: 'manual:' + nickname, sequence: String(next++), nickname }, cells, solid: sharedGroup(cells), unassigned: false, suffix: '' }
  })
})
const legend = computed(() => [...new Set((draft.value.cars ?? []).map((_, car) => colorGroup(car)))])
const resultDetail = computed(() => {
  const summary = validation.value?.summary
  if (!summary) return ''
  const incomplete = summary.total - summary.fullCount
  const missing = summary.details.at(-1)?.missing ?? []
  const tail = incomplete === 1 && missing.length ? ' · 尾车缺 ' + missing.join('、') + ' 号' : ''
  return summary.fullCount + '辆满车' + (tail || (incomplete ? ' · ' + incomplete + '辆未满' : ''))
})
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }
watch([draft, history], () => {
  try { localStorage.setItem(key, JSON.stringify({ draft: draft.value, history: history.value })) }
  catch { message.value = '本地存储不可用或空间不足。' }
}, { deep: true })

function invalidate() {
  draft.value.cars = null
  draft.value.manualSeats = []
  draft.value.locks = []
  undoStack.value = []
  selected.value = null
  message.value = ''
}
// Clears the chain text and its result; positions and car count stay as they are.
function clearChain() {
  draft.value.raw = ''
  invalidate()
}
function editLine(line: number, value: string) {
  const lines = draft.value.raw.split(/\r?\n/u)
  lines[line - 1] = value
  draft.value.raw = lines.join('\n')
  invalidate()
}
function temperature(position: string, value: string) {
  if (value === 'auto') delete draft.value.temperatures[position]
  else draft.value.temperatures[position] = value as Temperature
  invalidate()
}
function saveHistory() {
  const snapshot = clone(draft.value)
  const previous = history.value.filter((item) => item.raw !== snapshot.raw
    || item.positionText !== snapshot.positionText || item.carCount !== snapshot.carCount)
  history.value = [snapshot, ...previous].slice(0, 20)
}
async function run() {
  if (!preview.value.parsed || preview.value.parsed.issues.length || !demand.value || draft.value.locks.length) return
  busy.value = true
  message.value = ''
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  try {
    const result = arrange(people.value, settings.value)
    draft.value.cars = result.cars
    draft.value.manualSeats = []
    undoStack.value = []
    selected.value = null
    message.value = '排车完成'
    if (result.validation.valid) {
      saveHistory()
      if (result.cars.length && draft.value.raw !== sample) {
        void countArrangement(draft.value.raw, {
          people: demand.value.activeCount, claims: demand.value.totalClaims,
          cars: result.cars.length, full: result.validation.summary.fullCount,
        })
      }
    }
  } catch (error) { message.value = (error as Error).message }
  finally { busy.value = false }
}
function name(id: string) { return people.value.find((person) => person.id === id)?.nickname ?? id }
function occupant(car: number, position: string) {
  return draft.value.cars?.[car]?.assignments.find((assignment) => assignment.position === position)
}
function manualName(car: number, position: string) {
  return manualSeats.value.find((seat) => seat.car === car && seat.position === position)?.name ?? ''
}
function withoutManual(car: number, position: string) {
  return manualSeats.value.filter((seat) => seat.car !== car || seat.position !== position)
}
function setManual(car: number, position: string, value: string) {
  const name = value.trim()
  if (!draft.value.cars || occupant(car, position) || name === manualName(car, position)) return
  checkpoint()
  draft.value.manualSeats = [...withoutManual(car, position), ...name ? [{ car, position, name }] : []]
  message.value = name ? '已填写第 ' + (car + 1) + ' 车 ' + position + ' 号' : '已清空第 ' + (car + 1) + ' 车 ' + position + ' 号'
  if (validation.value?.valid) saveHistory()
}
function slotKey(car: number, position: string) { return car + ':' + position }
function locked(car: number, position: string) { return draft.value.locks.includes(slotKey(car, position)) }
function checkpoint() { undoStack.value.push(clone({ cars: draft.value.cars, locks: draft.value.locks, manualSeats: manualSeats.value })) }
function toggleLock(car: number, position: string) {
  checkpoint()
  const key = slotKey(car, position)
  draft.value.locks = locked(car, position) ? draft.value.locks.filter((slot) => slot !== key) : [...draft.value.locks, key]
  if (validation.value?.valid) saveHistory()
}
function undo() {
  const previous = undoStack.value.pop()
  if (!previous) return
  Object.assign(draft.value, previous)
  selected.value = null
  message.value = '已撤销'
  if (validation.value?.valid) saveHistory()
}
function selectSlot(car: number, position: string) {
  const cars = draft.value.cars
  if (!cars || locked(car, position)) return
  const from = selected.value
  if (!from) {
    if (occupant(car, position)) selected.value = { car, position }
    return
  }
  selected.value = null
  if (from.car === car || from.position !== position || locked(from.car, position)) return
  const source = occupant(from.car, position)!
  const target = occupant(car, position)
  checkpoint()
  cars[from.car].assignments = cars[from.car].assignments.filter((item) => item.position !== position)
  cars[car].assignments = cars[car].assignments.filter((item) => item.position !== position)
  if (target) cars[from.car].assignments.push(target)
  cars[car].assignments.push(source)
  const typed = manualName(car, position)
  if (typed) draft.value.manualSeats = [...withoutManual(car, position), { car: from.car, position, name: typed }]
  message.value = validation.value?.valid ? '已调整分配' : '调整后存在冲突，请检查校验结果。'
  if (validation.value?.valid) saveHistory()
}
function setSlot(car: number, position: string, value: string) {
  const cars = draft.value.cars
  if (!cars || locked(car, position)) return
  const options = availableClaims(position)
  const assignment = value !== 'remove' ? options[Number(value)]?.assignment : undefined
  if (value !== 'remove' && !assignment) return
  checkpoint()
  cars[car].assignments = cars[car].assignments.filter((item) => item.position !== position)
  if (assignment) {
    cars[car].assignments.push(assignment)
    draft.value.manualSeats = withoutManual(car, position)
  }
  selected.value = null
  message.value = validation.value?.valid ? '已调整分配' : '调整后存在冲突，请检查校验结果。'
  if (validation.value?.valid) saveHistory()
}
const claimOptions = computed(() => {
  const assigned = new Set(draft.value.cars?.flatMap((car) =>
    car.assignments.map(({ participantId, claimIndex }) => participantId + ':' + claimIndex)))
  const options = new Map<string, { label: string; assignment: Car['assignments'][number] }[]>()
  for (const person of people.value) {
    person.positions.forEach((position, claimIndex) => {
      if (assigned.has(person.id + ':' + claimIndex)) return
      const items = options.get(position) ?? []
      items.push({
        label: person.nickname + ' · 第' + (claimIndex + 1) + '项',
        assignment: { participantId: person.id, claimIndex, position },
      })
      options.set(position, items)
    })
  }
  return options
})
function availableClaims(position: string) { return claimOptions.value.get(position) ?? [] }
const carLines = computed(() => validation.value?.summary.details.map(({ carNumber, missing }) => ({
  title: '第 ' + carNumber + ' 车' + (missing.length ? ' · 缺 ' + missing.join('、') : ' · 已满'),
  seats: positions.value.map((position) => {
    const assignment = occupant(carNumber - 1, position)
    return position + '号' + (assignment ? ' ' + name(assignment.participantId) + (assignment.claimIndex === null ? '（补）' : '') : '')
  }),
})) ?? [])
const exported = ref<{ url: string } | null>(null)
const exporting = ref(false)
async function download() {
  if (!roster.value || exporting.value) return
  exporting.value = true
  try {
    // Let the browser paint the spinner before the main thread is busy drawing the image.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
    const blob = await renderRosterImage(roster.value)
    closeExport()
    exported.value = { url: URL.createObjectURL(blob) }
    message.value = ''
  } catch (error) { message.value = (error as Error).message }
  finally { exporting.value = false }
}
function closeExport() {
  if (exported.value) URL.revokeObjectURL(exported.value.url)
  exported.value = null
}
function load(item: Draft) {
  invalidate()
  draft.value = clone(item)
}
</script>

<template>
  <main>
    <section class="intro"><h1>GroupKit</h1><p>把微信群接龙排成车，按原顺序标记每一份认领。</p></section>
    <div class="workspace">

        <section class="panel">
          <div class="heading"><h2>接龙原文</h2><div class="heading-actions"><button class="quiet" :disabled="!draft.raw" @click="clearChain">清空</button><button class="quiet" @click="load({...initial, raw: sample})">载入匿名示例</button></div></div>
          <textarea v-model="draft.raw" aria-label="接龙原文" rows="5" placeholder="#接龙&#10;1. 示例A 2357&#10;2. 示例B 2可带" @input="invalidate"></textarea>
          <p class="hint">
            格式如「示例A 2357」，昵称末尾有数字请加空格<br>
            可以多带一个位置请备注可带，如「示例B 2可带」<br>
            愿意补满一辆车请备注可多带，如「示例C 2可多带」<br>
            已识别 {{ people.length }} 人
          </p>
          <details v-if="people.length || preview.parsed?.issues.length" :open="Boolean(preview.parsed?.issues.length)">
            <summary>解析预览与修正</summary>
            <div v-for="issue in preview.parsed?.issues" :key="issue.line" class="issue">
              <label>第 {{ issue.line }} 行 · {{ issue.message }}
                <input :value="issue.raw" @change="editLine(issue.line, ($event.target as HTMLInputElement).value)">
              </label>
              <button class="quiet" @click="editLine(issue.line, '')">忽略此行</button>
            </div>
            <div v-for="person in people" :key="person.id" class="preview-row">
              <label>第 {{ person.sequence }} 项
                <input :value="person.nickname + (person.originalClaim ? ' ' + person.originalClaim : '')"
                  @change="editLine(Number(person.id.slice(5)), person.sequence + '. ' + ($event.target as HTMLInputElement).value)">
              </label>
              <span>{{ person.positions.join('、') || '无认领' }}{{ person.canFillCar ? ' · 可多带' : person.canCarry ? ' · 可带' : '' }}</span>
            </div>
          </details>
        </section>
        <section class="panel">
          <h2>排车设置</h2>
          <div class="settings">

            <label>排车方式<select v-model="fixed" @change="invalidate"><option :value="false">自动排车</option><option :value="true">指定车数</option></select></label>
            <label v-if="fixed">指定车数<input v-model.number="draft.carCount" type="number" min="1" max="1000" @input="invalidate"></label>
          </div>
          <details class="advanced">
            <summary>高级设置</summary>
            <label class="field">位置编号<input v-model="draft.positionText" @input="invalidate"></label>
            <p class="hint">多位数编号用逗号分隔，如 1,2,10。</p>
          <p class="error" v-if="preview.error">{{ preview.error }}</p>
          <p class="error" v-else-if="!demand && people.length">请检查指定车数、参与者昵称和认领编号。</p>
          <template v-if="demand && people.length">
            <h3>认领统计</h3>
            <p class="hint">计划 {{ demand.target }} 车 · 理论满车上限 {{ demand.fullCarUpperBound }} 车</p>
            <div class="stats">
              <label v-for="[position, count] in demand.counts" :key="position">
                <span><b>{{ position }}号</b> {{ count }} 人次</span>
                <select :aria-label="position + '号冷热位'" :value="draft.temperatures[position] || 'auto'" @change="temperature(position, ($event.target as HTMLSelectElement).value)">
                  <option value="auto">自动 · {{ temperatureLabels[demand.temperatures.get(position)!] }}</option>
                  <option value="hot">{{ temperatureLabels.hot }}</option><option value="cold">{{ temperatureLabels.cold }}</option><option value="balanced">{{ temperatureLabels.balanced }}</option>
                </select>
              </label>
            </div>
          </template>
          </details>
          <button class="primary run" :disabled="busy || !demand || !demand.totalClaims || Boolean(preview.parsed?.issues.length) || Boolean(draft.locks.length)" @click="run">{{ busy ? '排车中…' : '开始排车' }}</button>
          <p v-if="draft.locks.length" class="hint">重新排车前请解锁已锁定的位置。</p>
        </section>
      <section class="panel results" v-if="validation">
        <h2>排车结果</h2>
        <strong class="summary">{{ validation.summary.label }}</strong>
        <p class="result-detail">{{ resultDetail }}</p>
        <p class="hint">{{ demand?.activeCount }} / {{ people.length }} 人有认领 · {{ demand?.totalClaims }} 份认领 · 已分配 {{ validation.summary.assignedCount }} 个车内位置</p>
        <div class="demand-line" v-if="demand">
          <span v-for="[position, count] in demand.counts" :key="position" :class="demand.temperatures.get(position)">
            {{ position }}号 {{ count }}份 · {{ temperatureLabels[demand.temperatures.get(position)!] }}
          </span>
        </div>
        <details class="diagnostics" :key="String(validation.valid)" :open="!validation.valid">
          <summary>排车诊断</summary>
          <p v-if="validation.valid" class="hint">独立校验通过</p>
          <div v-else class="check error">
            <strong>分配存在冲突</strong>
            <ul><li v-for="(issue, index) in validation.issues" :key="index">{{ issue.message }}</li></ul>
          </div>
        </details>
        <details class="rules">
          <summary>排车规则说明</summary>
          <p class="rule-text">{{ ruleText }}</p>
        </details>
      </section>
      <div v-if="validation" class="roster-block">
        <div class="segmented" role="group" aria-label="清单颜色">
          <button :aria-pressed="rosterColor === 'status'" @click="rosterColor = 'status'">按状态</button>
          <button :aria-pressed="rosterColor === 'car'" @click="rosterColor = 'car'">按车次</button>
        </div>
        <section ref="roster" class="panel roster">
          <h2>{{ rosterTitle }} {{ validation.summary.label }}</h2>
          <div class="legend" aria-label="颜色图例">
            <span v-for="group in legend" :key="group"><i :style="{ background: groupColor(group) }"></i>{{ groupLabel(group) }}</span>
          </div>
          <div v-for="{ person, cells, solid, unassigned, suffix } in rows" :key="person.id"
            class="roster-row" :class="{ unassigned }">
            <span class="sequence">{{ person.sequence }}.</span>
            <div class="roster-entry">
              <div class="claim" :class="{ continuous: solid !== undefined || unassigned }"
                :style="{ background: solid === undefined ? undefined : groupColor(solid) }">
                <strong>{{ person.nickname }}</strong>
                <span v-for="(cell, index) in cells" :key="index"
                  :data-car="cell.car === undefined ? undefined : cell.car + 1"
                  :aria-label="cell.label + (cell.car === undefined ? '，未分配' : '，第' + (cell.car + 1) + '车')"
                  :class="{ mark: cell.car !== undefined && solid === undefined, separated: index > 0 && (cell.label.length > 1 || cells[index - 1].label.length > 1) }"
                  :style="{ background: cell.car === undefined || solid !== undefined ? undefined : groupColor(colorGroup(cell.car)) }">{{ cell.label }}</span>
              </div>
              <span v-if="suffix" class="suffix">{{ suffix }}</span>
            </div>
          </div>
        </section>
        <button class="primary export" :disabled="!validation.valid || exporting" :aria-busy="exporting" @click="download">
          <span v-if="exporting" class="spinner" aria-hidden="true"></span>{{ exporting ? '正在导出…' : '导出彩色长图' }}
        </button>
      </div>
      <section class="panel" v-if="validation">
          <div class="heading car-heading"><h2>逐车分配</h2><button :disabled="!undoStack.length" @click="undo">撤销调整</button></div>
          <p class="hint">点击已分配位置，再点击其他车的同号位置可移动或交换。也可以补排、移除或锁定。</p>
          <p v-if="selected" role="status">已选第 {{ selected.car + 1 }} 车 {{ selected.position }} 号 <button @click="selected = null">取消</button></p>
          <div class="car-grid">
          <article class="car" v-for="(car, index) in carLines" :key="index">
            <h4 :style="{ background: carColor(index) }">{{ car.title }}</h4>
            <div class="seat" v-for="(position, seatIndex) in positions" :key="position">
              <button class="seat-name" :disabled="locked(index, position) || (selected ? selected.position !== position : !occupant(index, position))"
                :class="{ compact: !occupant(index, position) }"
                :aria-pressed="selected?.car === index && selected.position === position" @click="selectSlot(index, position)">{{ car.seats[seatIndex] }}</button>
              <input v-if="!occupant(index, position)" class="seat-input" :value="manualName(index, position)"
                :aria-label="'第' + (index + 1) + '车' + position + '号填写名字'" placeholder="空位，可填写名字" enterkeyhint="done"
                @change="setManual(index, position, ($event.target as HTMLInputElement).value)"
                @keydown.enter="($event.target as HTMLInputElement).blur()">
              <button v-if="occupant(index, position)" @click="toggleLock(index, position)">{{ locked(index, position) ? '解锁' : '锁定' }}</button>
              <select v-if="!locked(index, position) && (occupant(index, position) || availableClaims(position).length)" :aria-label="'调整第' + (index + 1) + '车' + position + '号'"
                value="" @change="setSlot(index, position, ($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
                <option value="" disabled>调整</option>
                <option v-if="occupant(index, position)" value="remove">移除</option>
                <option v-for="(claim, claimIndex) in availableClaims(position)" :value="claimIndex" :key="claimIndex">{{ claim.label }}</option>
              </select>
            </div>
          </article>
          </div>
      </section>
      <p v-if="message" role="status" class="status">{{ message }}</p>
      <div v-if="exported" class="export-overlay" role="dialog" aria-modal="true" aria-label="导出图片" @click.self="closeExport">
        <div class="export-sheet">
          <div class="export-image"><img :src="exported.url" alt="彩色接龙长图"></div>
          <p class="hint">长按图片可存储到照片或转发</p>
          <div class="actions">
            <button @click="closeExport">关闭</button>
          </div>
        </div>
      </div>
        <details class="panel history">
          <summary>本地历史</summary>
          <p v-if="!history.length" class="hint">排车后自动保存到此浏览器。</p>
          <div class="history-row" v-for="(item, index) in history" :key="index">
            <button class="quiet" @click="load(item)">{{ parseChain(item.raw, item.positionText.trim().match(/^[0-9]+$/u) ? [...item.positionText.trim()] : item.positionText.trim().split(/[,，、\s]+/u)).title || '接龙记录' }} · {{ item.cars ? item.cars.length + ' 车' : '待排车' }}</button>
            <button class="quiet" aria-label="删除历史记录" @click="history.splice(index, 1)">删除</button>
          </div>
        </details>
    </div>
    <footer>GroupKit · 接龙内容、设置和历史保存在当前浏览器。网站只统计访问量，以及排车的次数、人数、认领数和车数，不上传昵称和接龙内容。</footer>
  </main>
</template>


