import { improveArrangement, MAX_CANDIDATES } from './local-search.ts'
import { arrangementObjectives } from './objectives.ts'
import type { Demand } from './statistics.ts'
import type { AllocationExplanation, ArrangementSettings, Assignment, Car, Participant } from './types.ts'

type Claim = Assignment & { claimIndex: number }
interface Extra { participant: Participant; position: string }

/**
 * Same-car seating is only a preference, so every position is an independent
 * column of seats. Entitlements are therefore decided per position with
 * augmenting paths, and cars are filled afterwards. No bounded search is needed.
 */
export function allocateSeats(people: readonly Participant[], settings: ArrangementSettings, demand: Demand) {
  const most = Math.min(demand.target, demand.fullCarUpperBound)
  for (let k = most; k > 0; k--) {
    // 可带 comes first. Only if that is not enough does one 可多带 person complete the last car.
    for (const filler of [undefined, ...people.filter(p => p.canFillCar && p.positions.length)]) {
      const plan = fillCars(k, filler)
      if (plan) return plan
    }
  }
  function fillCars(k: number, filler?: Participant) {
    const missing = settings.positions.flatMap(position =>
      Array.from({ length: Math.max(0, k - demand.counts.get(position)!) }, (_, copy) => ({ position, copy })))
    // The filler can take one copy of each position, so carriers must cover the others first.
    const gaps = [...missing.filter(gap => gap.copy), ...missing.filter(gap => !gap.copy)].map(gap => gap.position)
    const optional = filler ? missing.filter(gap => !gap.copy).length : 0
    // Reserve one seat for a carrier only when the full cars depend on it.
    const reserved = new Set<Participant>()
    const distribute = (takers?: readonly Participant[]) =>
      distributeTiers(people, settings, demand, k, gaps, reserved, filler, gaps.length - optional, takers)
    while (true) {
      let plan = distribute()
      if (plan.cars) {
        // Cold seats taken on as extras count as contribution, which can change who gets the hot ones.
        // Repeat with the same takers so that the priority matches the final cars.
        for (let tries = 0, counted: readonly Participant[] = []; tries < 5; tries++) {
          const { takers } = plan
          if (takers.every((p, i) => p === counted[i])) break
          const next = distribute(takers)
          if (!next.cars) break
          plan = next
          counted = takers
        }
        return { ...plan, cars: plan.cars! }
      }
      const next = plan.fillerUnseated ? filler! : people.find(p =>
        p.canCarry && p.positions.length && !reserved.has(p) && !plan.matched.has(p)) ?? filler
      if (!next || reserved.has(next)) return
      reserved.add(next)
    }
  }
  const plan = distributeTiers(people, settings, demand, 0, [], new Set())
  return { ...plan, cars: plan.cars! }
}

function distributeTiers(people: readonly Participant[], settings: ArrangementSettings, demand: Demand,
  k: number, gaps: string[], reserved: ReadonlySet<Participant>, filler?: Participant, required = gaps.length,
  previous: readonly Participant[] = []) {
  const { positions } = settings
  const hot = (s: string) => demand.temperatures.get(s) === 'hot'
  const claims: Claim[] = people.flatMap(p => p.positions.map((position, claimIndex) =>
    ({ participantId: p.id, position, claimIndex })))
  const byId = new Map(people.map(p => [p.id, p]))
  const used = new Set<Claim>()
  const explanation: AllocationExplanation = { awards: [], rejected: [] }
  const tailCount = settings.carCount === undefined ? Math.min(1, demand.target - k) : settings.carCount - k
  const full: Car[] = Array.from({ length: k }, () => ({ assignments: [] }))
  const tail: Car[] = Array.from({ length: tailCount }, () => ({ assignments: [] }))
  const cold = new Map<string, number>()
  const contribute = (id: string, position: string) => {
    if (demand.temperatures.get(position) === 'cold') cold.set(id, (cold.get(id) ?? 0) + 1)
  }
  // Who takes each gap, in the order of `gaps`.
  const takers: Participant[] = []
  previous.forEach((p, i) => contribute(p.id, gaps[i]))
  const extras: Extra[] = []
  const matched = new Set<Participant>()
  let fillerUnseated = false
  function place(group: Car[], a: Assignment) {
    const available = group.filter(c => !c.assignments.some(b => b.position === a.position))
    const car = available.find(c => c.assignments.some(b => b.participantId === a.participantId)) ?? available[0]
    if (!car) return false
    car.assignments.push(a)
    return true
  }
  // Decide who sits in a tier before deciding which car they sit in.
  function takeCold(size: number) {
    const taken: Claim[] = []
    const left = new Map(positions.map(position => [position, size]))
    const waiting = claims.filter(a => !hot(a.position) && !used.has(a))
    const mustSeat = (a: Claim) => {
      const p = byId.get(a.participantId)!
      return size === k && reserved.has(p) && !p.positions.some(hot)
        && a.claimIndex === p.positions.findIndex(position => !gaps.includes(position))
    }
    for (const a of [...waiting.filter(mustSeat), ...waiting.filter(a => !mustSeat(a))]) {
      if (!left.get(a.position)) continue
      left.set(a.position, left.get(a.position)! - 1)
      used.add(a)
      taken.push(a)
    }
    return taken
  }
  const fullCold = takeCold(k)
  // 均衡 seats follow the chain order like cold ones, but bring no priority.
  for (const a of fullCold) contribute(a.participantId, a.position)
  const byPerson = new Map(people.map(p => [p.id, [] as Claim[]]))
  for (const a of claims) if (hot(a.position)) byPerson.get(a.participantId)!.push(a)
  const order = people.map(p => ({ p, total: cold.get(p.id) ?? 0 })).sort((a, b) => b.total - a.total)
  let round = 0
  for (const group of [full, tail]) {
    const seated = group === full ? fullCold : takeCold(tail.length)
    // A ticket keeps its owner and round. Augmenting paths may change its
    // position within this tier only, never borrowing a committed copy.
    type Ticket = { p: Participant; round: number; stage: number; claim?: Claim }
    const tickets: Ticket[] = []
    const buckets = new Map(positions.filter(hot).map(pos => [pos, {
      capacity: group.length - (group === full ? gaps.filter(gap => gap === pos).length : 0),
      owners: [] as Ticket[],
    }]))
    function insert(t: Ticket, seen: Set<string>): boolean {
      const choices = byPerson.get(t.p.id)!.filter(a => !used.has(a) && !seen.has(a.position))
      for (const a of choices) {
        const bucket = buckets.get(a.position)!
        if (bucket.owners.length >= bucket.capacity) continue
        bucket.owners.push(t)
        if (t.claim) used.delete(t.claim)
        t.claim = a
        used.add(a)
        return true
      }
      for (const a of choices) {
        if (seen.has(a.position)) continue
        seen.add(a.position)
        const owners = buckets.get(a.position)!.owners
        const i = owners.findIndex(other => other.p !== t.p && insert(other, seen))
        if (i < 0) continue
        // The displaced ticket now owns a different copy.
        owners[i] = t
        if (t.claim) used.delete(t.claim)
        t.claim = a
        used.add(a)
        return true
      }
      return false
    }
    function grant(p: Participant, stage: number) {
      const ticket = { p, stage, round: stage === 2 ? round + 1 : 1 }
      if (!insert(ticket, new Set())) return false
      tickets.push(ticket)
      return true
    }
    // A reserved seat counts as that person's first turn.
    const early = new Set<Participant>()
    if (group === full) {
      for (const { p, total } of order) {
        if (reserved.has(p) && p.positions.some(hot) && grant(p, total ? 2 : 4)) early.add(p)
      }
    }
    const contributors = order.filter(row => row.total && byPerson.get(row.p.id)!.length)
    while (true) {
      const before = tickets.length
      for (const { p } of contributors) if (round || !early.has(p)) grant(p, 2)
      if (tickets.length === before && (round || !early.size)) break
      round++
    }
    for (const { p, total } of order) {
      if (!total) while (grant(p, 4)) { /* exhaust this signup */ }
    }
    const seats = [...seated, ...tickets.map(t => t.claim!)]
    if (group === full && gaps.length && !seatCarriers(seats)) return { matched, fillerUnseated, explanation, takers }
    // Seat smaller bundles first, without changing the award sequence.
    const placed = new Set(group.flatMap(c => c.assignments))
    for (const a of [...seated, ...[...tickets].sort((x, y) => x.p.positions.length - y.p.positions.length).map(t => t.claim!)]) {
      if (!placed.has(a)) place(group, a)
    }
    if (group === tail) fillTail()
    for (const ticket of tickets) {
      explanation.awards.push({ ...ticket.claim!, nickname: ticket.p.nickname, stage: ticket.stage, round: ticket.round,
        reason: ticket.stage === 2 ? '按贡献分轮' : '剩余热位按接龙顺序' })
    }
  }
  // Give every gap to a different carrier who also holds a seat in that car.
  function seatCarriers(seats: Claim[]) {
    const own = (p: Participant, gap: string) => seats.filter(a => a.participantId === p.id && a.position !== gap)
    const carriers = people.filter(p => p.canCarry && seats.some(a => a.participantId === p.id))
    const byGap = new Map<number, Participant>()
    function match(i: number, seen: Set<Participant>): boolean {
      for (const p of carriers) {
        if (seen.has(p) || !own(p, gaps[i]).length) continue
        seen.add(p)
        const held = [...byGap].find(([, other]) => other === p)?.[0]
        if (held !== undefined && !match(held, seen)) continue
        byGap.set(i, p)
        return true
      }
      return false
    }
    // Carriers must cover the first gaps and the position of the filler's own seat.
    // `spare` limits how many further gaps they take off the filler.
    function assign(spare: number, anchor?: string) {
      byGap.clear()
      const must = (i: number) => i < required || gaps[i] === anchor
      const first = [...gaps.keys()].filter(must)
      const later = [...gaps.keys()].filter(i => !must(i)).slice(0, spare)
      const covered = first.map(i => match(i, new Set())).every(Boolean)
      for (const i of later) match(i, new Set())
      for (const p of byGap.values()) matched.add(p)
      return covered
    }
    const free = (car: Car, position: string) => !car.assignments.some(a => a.position === position)
    function seat(i: number): boolean {
      if (i === gaps.length) return true
      const p = byGap.get(i)
      if (!p) return seat(i + 1)
      for (const car of full) {
        if (!free(car, gaps[i])) continue
        for (const a of own(p, gaps[i])) {
          if (!free(car, a.position)) continue
          car.assignments.push({ participantId: p.id, position: gaps[i], claimIndex: null }, a)
          if (seat(i + 1)) return true
          car.assignments.length -= 2
        }
      }
      return false
    }
    const keep = () => {
      byGap.clear()
      previous.forEach((p, i) => { if (p !== filler) byGap.set(i, p) })
    }
    if (!filler) {
      if (previous.length) keep()
      if (!(previous.length && seat(0)) && (!assign(0) || !seat(0))) return false
    } else {
      const anchors = seats.filter(a => a.participantId === filler.id)
      fillerUnseated = !anchors.length
      // Everything the filler takes on goes into one car, next to their own seat.
      const fits = (anchor: Claim, spare?: number) => {
        if (spare === undefined) keep()
        else if (!assign(spare, anchor.position)) return false
        if (gaps.some((position, i) => !byGap.has(i) && position === anchor.position)) return false
        full[0].assignments.push(anchor, ...gaps.filter((_, i) => !byGap.has(i))
          .map(position => ({ participantId: filler.id, position, claimIndex: null })))
        if (seat(0)) return true
        full[0].assignments.length = 0
        return false
      }
      // Let carriers take as many gaps as can actually be seated.
      const limits = Array.from({ length: gaps.length + 1 }, (_, i) => gaps.length - i)
      const kept = previous.length > 0 && anchors.some(anchor => fits(anchor))
      if (!kept && !limits.some(spare => anchors.some(anchor => fits(anchor, spare)))) return false
    }
    gaps.forEach((position, i) => {
      const participant = byGap.get(i) ?? filler!
      extras.push({ participant, position })
      takers.push(participant)
    })
    return true
  }
  // Remaining carriers may fill a tail seat next to their own, scarcest position first.
  function fillTail() {
    const scarce = [...positions].sort((a, b) => demand.counts.get(a)! - demand.counts.get(b)!)
    for (const participant of people) {
      if (!participant.canCarry || extras.some(e => e.participant === participant)) continue
      for (const car of tail) {
        if (!car.assignments.some(a => a.participantId === participant.id)) continue
        const position = scarce.find(pos => !car.assignments.some(a => a.position === pos))
        if (!position) continue
        car.assignments.push({ participantId: participant.id, position, claimIndex: null })
        extras.push({ participant, position })
        break
      }
    }
  }
  for (const a of claims) {
    const nickname = byId.get(a.participantId)!.nickname
    if (!used.has(a)) explanation.rejected.push({ ...a, nickname, reason: '名额已按优先级、轮次和接龙顺序占用' })
  }
  for (const { participant, position } of extras) {
    explanation.awards.push({ participantId: participant.id, position, claimIndex: null,
      nickname: participant.nickname, stage: 5, round: 1, reason: participant.canFillCar ? '可多带补位' : '可带补位' })
  }
  for (const car of [...full, ...tail]) car.assignments.sort((a, b) => positions.indexOf(a.position) - positions.indexOf(b.position))
  const objective = arrangementObjectives(people, settings, demand)
  const localSearch = { checked: 0, accepted: 0, limited: false }
  const anchored = (cars: Car[]) => cars.every(({ assignments }) => assignments.every(a => a.claimIndex !== null ||
    assignments.some(b => b.participantId === a.participantId && b.claimIndex !== null)))
  if (settings.localSearch !== false) {
    for (const group of [full, tail]) {
      if (group.length < 2) continue
      const result = improveArrangement(group, positions, [], candidate => {
        const score = objective(candidate)
        return [score.full, score.completeGroups, -score.splits]
      }, anchored, MAX_CANDIDATES - localSearch.checked)
      group.splice(0, group.length, ...result.cars)
      localSearch.checked += result.checked
      localSearch.accepted += result.accepted
      localSearch.limited ||= result.limited
    }
  }
  return { cars: [...full, ...tail], matched, fillerUnseated, explanation, takers, localSearch }
}
