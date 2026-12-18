import { PRIORITY_POSITION } from './types.ts'
import { claimGroups } from './rules.ts'
import { allocateInventorySix, INVENTORY_SIX_CAPACITY } from './inventory.ts'
import { improveArrangement, MAX_CANDIDATES } from './local-search.ts'
import { arrangementObjectives, compareScores } from './objectives.ts'
import type { Demand } from './statistics.ts'
import type { AllocationExplanation, ArrangementSettings, Assignment, Car, Participant } from './types.ts'

type Explore = (visit: (cars: Car[]) => boolean, needs: Map<string, number>, hot: (pos: string) => boolean) => void
type Award = AllocationExplanation['awards'][number]

export function distribute(people: readonly Participant[], settings: ArrangementSettings, demand: Demand,
  seed: Car[], spend: () => boolean, explore: Explore, limited: () => boolean, valid: (cars: Car[]) => boolean,
  enter: (stage: number, label: string) => void) {
  const secondary = demand.sixMode === 'secondary'
  const six = (pos: string) => secondary && pos === PRIORITY_POSITION
  const needs = new Map<string, number>()
  const hot = (pos: string) => !six(pos) && demand.temperatures.get(pos) === 'hot'
  const cold = (pos: string) => !six(pos) && demand.temperatures.get(pos) === 'cold'
  const secondaryCounts = new Map(people.map(p => [p.id, p.positions.filter(six).length]))
  const byId = new Map(people.map(p => [p.id, p]))
  const originals = people.flatMap(p => p.positions.map((position, claimIndex) =>
    ({ participantId: p.id, position, claimIndex })))
  const key = (a: Assignment) => JSON.stringify([a.participantId, a.claimIndex])
  function inspect(cars: Car[]) {
    const inventorySix = allocateInventorySix(people, settings, demand, cars, needs)
    const all = [...cars.flatMap(c => c.assignments), ...inventorySix]
    const claims = all.filter(a => a.claimIndex !== null)
    const contributions = new Map<string, number>()
    for (const a of claims) {
      if (cold(a.position)) contributions.set(a.participantId, (contributions.get(a.participantId) ?? 0) + 1)
    }
    const coldCount = (id: string) => contributions.get(id) ?? 0
    const sixes = claims.filter(a => six(a.position))
    const stage = (id: string) => coldCount(id) + secondaryCounts.get(id)! > 0 ? 2 : 4
    const seats = new Map<string, Assignment[]>()
    for (const a of claims) {
      if (!hot(a.position)) continue
      if (!seats.has(a.participantId)) seats.set(a.participantId, [])
      seats.get(a.participantId)!.push(a)
    }
    return { cars, inventorySix, all, seats, stage, sixes, coldCount }
  }
  let plan = inspect(seed)
  const sixRequired = secondary ? demand.counts.get(PRIORITY_POSITION)! : 0
  if (plan.sixes.length < sixRequired && !limited()) {
    explore(cars => {
      const candidate = inspect(cars)
      if (candidate.sixes.length > plan.sixes.length) plan = candidate
      return plan.sixes.length === sixRequired
    }, needs, hot)
  }
  const grants: Award[] = []
  const explanation: AllocationExplanation = { awards: [], rejected: [] }
  const reasons = ['', '次一级冷位', '按贡献总数、原始冷位数和接龙顺序分轮', '', '剩余热位按接龙顺序']
  // A grant owns one seat, but its claim may move when a later round needs an exchange.
  function commit(next: typeof plan, winner?: { p: Participant; stage: number; round: number }) {
    plan = next
    const stock = new Set<Assignment>(next.inventorySix)
    const used = new Map<string, number>()
    for (const grant of grants) {
      const id = grant.participantId
      const index = used.get(id) ?? 0
      const seat = next.seats.get(id)![index]
      used.set(id, index + 1)
      Object.assign(grant, seat, { reason: reasons[grant.stage] + (stock.has(seat) ? `（额外${PRIORITY_POSITION}号）` : '') })
    }
    if (winner) {
      const { p, stage, round } = winner
      const seat = next.seats.get(p.id)![needs.get(p.id)! - 1]
      grants.push({ ...seat, nickname: p.nickname, stage, round,
        reason: reasons[stage] + (stock.has(seat) ? `（额外${PRIORITY_POSITION}号）` : '') })
    }
    explanation.awards = next.sixes.map(a => ({ ...a, nickname: byId.get(a.participantId)!.nickname,
      stage: 1, round: 1, reason: reasons[1] + (stock.has(a) ? '（额外）' : '（车内）') }))
    explanation.awards.push(...grants)
  }
  commit(plan)
  const lockedCold = new Map<string, number>()
  const slots = (pos: string) => seed.length + (pos === PRIORITY_POSITION && demand.sixMode === 'hot' ? INVENTORY_SIX_CAPACITY : 0)
  const capacity = settings.positions.filter(hot).reduce((sum, pos) => sum + slots(pos), 0)
  function fits(next: typeof plan, exact = false) {
    if (next.sixes.length < Math.min(sixRequired, plan.sixes.length)) return false
    for (const [id, count] of needs) {
      if (next.coldCount(id) !== lockedCold.get(id) || (next.seats.get(id)?.length ?? 0) < count) return false
    }
    return !exact || [...next.seats].every(([id, seats]) => seats.length === needs.get(id))
  }

  // Necessary matching bound. Each copy has unit capacity, each position has one slot per car.
  function matchable() {
    const owners = new Map<string, string[]>()
    function insert(id: string, seen: Set<string>): boolean {
      const p = byId.get(id)!
      for (const pos of p.positions) {
        if (!hot(pos) || seen.has(pos)) continue
        const list = owners.get(pos) ?? []
        const copies = p.positions.filter(x => x === pos).length
        if (list.filter(x => x === id).length >= copies) continue
        seen.add(pos)
        if (list.length < slots(pos)) {
          list.push(id)
          owners.set(pos, list)
          return true
        }
        const i = list.findIndex(other => other !== id && insert(other, seen))
        if (i >= 0) {
          list[i] = id
          return true
        }
      }
      return false
    }
    for (const [id, count] of needs) {
      for (let i = 0; i < count; i++) if (!insert(id, new Set())) return false
    }
    return true
  }

  let exchanges = 0
  // Try a direct transfer before rebuilding the grid. Keep part of the local
  // search budget available for rounds that outlive the global search.
  // Move an anchored ordinary bundle to the target car by exchanging occupied
  // positions only. No existing car loses a seat. Structural validation below
  // also checks any claim displaced back to the source car.
  function moveBundle(cars: Car[], target: number, claim: Assignment) {
    const person = byId.get(claim.participantId)!
    if (person.splittable || settings.allowOrdinaryAcrossCars) return
    const group = claimGroups(person).find(indices => indices.includes(claim.claimIndex!))!
    const belongs = (item: Assignment) => item.participantId === person.id &&
      item.claimIndex !== null && group.includes(item.claimIndex)
    const source = cars.findIndex(c => c.assignments.some(belongs))
    if (source < 0 || source === target) return
    const from = cars[source].assignments
    const to = cars[target].assignments
    const moving = from.filter(belongs)
    const replace = (a: Assignment) => to.find(b => b.position === a.position)
    if (!moving.every(replace)) return
    cars[source] = { assignments: from.map(a => belongs(a) ? replace(a)! : a) }
    cars[target] = { assignments: to.map(a => moving.find(b => b.position === a.position) ?? a) }
  }

  function transfer(start: typeof plan) {
    let next = start
    for (const [id, count] of needs) {
      if (next.coldCount(id) !== lockedCold.get(id)) return
      if ((next.seats.get(id)?.length ?? 0) >= count) continue
      const used = new Set(next.all.map(key))
      const options = originals.filter(a => a.participantId === id && hot(a.position) && !used.has(key(a))).reverse()
      let found = false
      for (const a of options) {
        for (const [index, car] of next.cars.entries()) {
          const donor = car.assignments.find(item => item.position === a.position)
          if (donor && donor.claimIndex !== null &&
            (next.seats.get(donor.participantId)?.length ?? 0) <= (needs.get(donor.participantId) ?? 0)) continue
          if (exchanges >= (limited() ? MAX_CANDIDATES : MAX_CANDIDATES / 2)) return
          exchanges++
          const cars = next.cars.slice()
          const assignments = car.assignments.filter(item => item !== donor).concat(a)
          assignments.sort((x, y) => settings.positions.indexOf(x.position) - settings.positions.indexOf(y.position))
          cars[index] = { assignments }
          moveBundle(cars, index, a)
          if (!valid(cars)) continue
          const trial = inspect(cars)
          if ((trial.seats.get(id)?.length ?? 0) < count) continue
          next = trial
          found = true
          break
        }
        if (found) break
      }
      if (!found) return
    }
    return fits(next) ? next : undefined
  }

  function grant(p: Participant, stage: number, round: number, coldCount: number) {
    const old = needs.get(p.id) ?? 0
    needs.set(p.id, old + 1)
    lockedCold.set(p.id, coldCount)
    const current = demand.sixMode === 'hot' ? inspect(plan.cars) : plan
    let witness = fits(current) ? current : undefined
    if (!witness && (limited() || matchable())) {
      witness = transfer(current)
      if (!witness && !limited()) {
        explore(cars => {
          const next = inspect(cars)
          if (!fits(next)) return false
          witness = next
          return true
        }, needs, hot)
      }
    }
    if (witness) {
      commit(witness, { p, stage, round })
      return true
    }
    if (old) needs.set(p.id, old)
    else {
      needs.delete(p.id)
      lockedCold.delete(p.id)
    }
    return false
  }

  const failures = new Map<string, string>()
  function reject(p: Participant, stage: number, round: number) {
    for (const pos of new Set(p.positions.filter(hot))) {
      const taken = grants.filter(a => a.position === pos)
      const reason = taken.length === slots(pos)
        ? '名额已按优先级、轮次和接龙顺序占用（' + taken.map(a => a.nickname).join('、') + '）'
        : limited() ? '搜索达到上限，未找到可行交换'
          : '无法在保留满车数、同车组合和已有轮次权益时追加'
      failures.set(JSON.stringify([p.id, stage, pos]), '阶段 ' + stage + ' 第 ' + round + ' 轮，' + reason)
    }
  }
  // A signup is only an upper bound on cold contribution. Try its strongest
  // feasible rank first, counting only original seats in the witness. Split
  // or repeated groups may still qualify later with fewer actual cold seats.
  const candidates = people.flatMap((p, order) => {
    const heat = p.positions.filter(hot).length
    if (!heat) return []
    const extra = secondaryCounts.get(p.id)!
    const max = p.positions.filter(cold).length
    const partial = p.splittable || claimGroups(p).length > 1 ||
      (demand.sixMode === 'cold' && p.positions.includes(PRIORITY_POSITION))
    const min = partial ? 0 : max
    return Array.from({ length: max - min + 1 }, (_, i) => ({
      p, order, heat, coldCount: max - i, total: max - i + extra,
    })).filter(row => row.total > 0)
  }).sort((a, b) => b.total - a.total || b.coldCount - a.coldCount || a.order - b.order)

  let pool = candidates
  for (let round = 1; pool.length; round++) {
    const winners: typeof candidates = []
    for (const row of pool) {
      const { p, coldCount, heat } = row
      if ((needs.get(p.id) ?? 0) >= round) continue
      enter(2, `阶段 2 第 ${round} 轮 ${p.id}`)
      if (!limited() && grants.length < capacity) spend()
      if (grants.length < capacity && grant(p, 2, round, coldCount)) {
        if (heat > round) winners.push(row)
      } else reject(p, 2, round)
    }
    pool = winners
  }
  for (const p of people) {
    if (needs.has(p.id) || (secondary && p.positions.includes(PRIORITY_POSITION))) continue
    const singleGroup = !p.splittable && new Set(p.positions).size === p.positions.length
    if (singleGroup && plan.stage(p.id) === 2) continue
    for (let i = 0; i < p.positions.filter(hot).length; i++) {
      enter(4, `阶段 4 ${p.id} 第 ${i + 1} 份`)
      if (grants.length === capacity || !grant(p, 4, 1, 0)) {
        reject(p, 4, 1)
        break
      }
    }
  }

  enter(5, '阶段 5 组合优化')
  const objective = arrangementObjectives(people, settings, demand)
  function rank(cars: Car[]) {
    const { full, completeGroups, splits, assigned, extras } = objective(cars, allocateInventorySix(people, settings, demand, cars, needs))
    const filledHot = cars.flatMap(c => c.assignments).filter(a => hot(a.position) || (six(a.position)
      && demand.temperatures.get(a.position) === 'hot')).length
    return [full, filledHot, completeGroups, -splits, assigned - extras, assigned]
  }
  // With no carries and all independent stock accounted for, the number of
  // seats is bounded by grants plus the available non-hot claims. Each complete
  // group consumes its own hot claims, even for repeated bundles.
  function optimal(cars: Car[]) {
    if (demand.sixMode === 'hot' || demand.carryCount) return false
    const stock = allocateInventorySix(people, settings, demand, cars, needs)
    const { full, assigned, splits, completeGroups } = objective(cars, stock)
    if (full < Math.min(demand.fullCarUpperBound, cars.length) || splits) return false
    const minStock = Math.max(0, sixRequired - cars.length)
    if (stock.length !== minStock) return false
    if (assigned + minStock !== grants.length + originals.filter(a => !hot(a.position)).length) return false
    let upper = 0
    for (const p of people) {
      let remaining = needs.get(p.id) ?? 0
      const costs = claimGroups(p).filter(group => group.length > 1)
        .map(group => group.filter(i => hot(p.positions[i])).length).sort((a, b) => a - b)
      for (const cost of costs) {
        if (cost > remaining) break
        upper++
        remaining -= cost
      }
    }
    return completeGroups === upper
  }
  let best = rank(plan.cars)
  let done = fits(plan, true) && optimal(plan.cars)
  if (!done && !limited() && (grants.length || plan.all.length < originals.length || demand.carryCount) && settings.localSearch !== false) {
    explore(cars => {
      const next = inspect(cars)
      if (!fits(next, true)) return false
      const score = rank(cars)
      if (compareScores(score, best) > 0) {
        best = score
        commit(next)
        done = optimal(cars)
      }
      return done
    }, needs, hot)
  }
  let localSearch = { checked: exchanges, accepted: 0, limited: false }
  if (!done && settings.localSearch !== false && seed.length * settings.positions.length <= 360) {
    const { cars, ...metrics } = improveArrangement(plan.cars, settings.positions, originals, rank,
      cars => fits(inspect(cars), true) && valid(cars), MAX_CANDIDATES - exchanges)
    localSearch = { ...metrics, checked: metrics.checked + exchanges }
    commit(inspect(cars))
  }
  for (const a of plan.all) {
    if (a.claimIndex === null && demand.temperatures.get(a.position) === 'hot') {
      explanation.awards.push({ ...a, stage: 5, round: 1, nickname: byId.get(a.participantId)!.nickname, reason: '可带补位' })
    }
  }
  // Close the outstanding claims only after the final exchange: a grant may
  // now refer to a different copy than when the failed request was recorded.
  const allocated = new Set(plan.all.map(key))
  for (const a of originals) {
    if (allocated.has(key(a))) continue
    const reason = !hot(a.position) ? '满车及同车组合限制'
      : failures.get(JSON.stringify([a.participantId, plan.stage(a.participantId), a.position])) ?? '满车、同车组合或已确定权益限制'
    explanation.rejected.push({ ...a, nickname: byId.get(a.participantId)!.nickname, reason })
  }
  return { cars: plan.cars, inventorySix: plan.inventorySix, explanation, localSearch }
}
