import { PRIORITY_POSITION } from './types.ts'
import { INVENTORY_SIX_CAPACITY } from './inventory.ts'
import { claimGroups, requiredClaims } from './rules.ts'
import { analyzeDemand } from './statistics.ts'
import type { ArrangementSettings, Car, InventorySix, Issue, ManualSeat, Participant, Position } from './types.ts'

export function summarizeCars(cars: readonly Car[], positions: readonly Position[], manualSeats: readonly ManualSeat[] = []) {
  const details = cars.map((car, index) => {
    const filled = new Set(car.assignments.map(({ position }) => position))
    for (const seat of manualSeats) if (seat.car === index) filled.add(seat.position)
    const missing = positions.filter((position) => !filled.has(position))
    return { carNumber: index + 1, missing, full: missing.length === 0 }
  })
  const incomplete = details.filter((car) => !car.full)
  const tail = details.at(-1)
  const total = cars.length
  let label = `${total}车`
  if (incomplete.length === 1 && tail === incomplete[0]) {
    label += `🌧️${tail.missing.join(tail.missing.some((position) => position.length > 1) ? ',' : '')}`
  }
  else if (incomplete.length) label += ` · ${incomplete.length}车未满`

  return {
    label, details, total, fullCount: total - incomplete.length,
    assignedCount: cars.reduce((sum, car) => sum + car.assignments.length, 0) + manualSeats.length,
    tailMissing: tail?.missing ?? [],
  }
}

export function validateArrangement(
  participants: readonly Participant[], settings: ArrangementSettings, cars: readonly Car[],
  plannedTotal = settings.carCount ?? cars.length,
  inventorySix: readonly InventorySix[] = [],
  manualSeats: readonly ManualSeat[] = [],
  checkFairness = true,
) {
  const issues: Issue[] = []
  const report = (code: string, message: string) => issues.push({ code, message })
  const summary = summarizeCars(cars, settings.positions, manualSeats)
  let demand
  try {
    demand = analyzeDemand(participants, settings, plannedTotal)
  } catch (error) {
    report('invalid-input', (error as Error).message)
    return { valid: false, issues, summary }
  }

  if (settings.carCount !== undefined && cars.length > settings.carCount) {
    report('car-limit', '车数超过指定数量。')
  }
  const people = new Map(participants.map((participant) => [participant.id, participant]))
  const configured = new Set(settings.positions)
  const placed = new Map<string, Map<number, number>>()
  const carried = new Set<string>()

  cars.forEach(({ assignments }, car) => {
    const occupied = new Set<Position>()
    const anchors = new Set<string>()
    const extras: string[] = []
    for (const { participantId, position, claimIndex } of assignments) {
      if (!configured.has(position)) report('invalid-position', `第${car + 1}车包含无效位置 ${position}。`)
      if (occupied.has(position)) report('duplicate-position', `第${car + 1}车重复分配位置 ${position}。`)
      occupied.add(position)
      const participant = people.get(participantId)
      if (!participant) {
        report('unknown-participant', `未知参与者 ${participantId}。`)
        continue
      }
      if (claimIndex === null) {
        if (!participant.canCarry || carried.has(participantId)) {
          report('invalid-carry', `${participant.nickname} 的额外补位不符合可带次数限制。`)
        }
        carried.add(participantId)
        extras.push(participantId)
        continue
      }
      if (!Number.isInteger(claimIndex) || participant.positions[claimIndex] !== position) {
        report('invalid-claim', `${participant.nickname} 没有对应的 ${position} 号认领。`)
        continue
      }
      let claims = placed.get(participantId)
      if (!claims) placed.set(participantId, claims = new Map())
      if (claims.has(claimIndex)) report('reused-claim', `${participant.nickname} 的同一份认领被重复使用。`)
      claims.set(claimIndex, car)
      anchors.add(participantId)
    }
    for (const id of extras) {
      if (!anchors.has(id)) report('unanchored-carry', `${people.get(id)!.nickname} 的补位缺少同车原始认领。`)
    }
  })

  const manualKeys = new Set<string>()
  for (const { car, position, name } of manualSeats) {
    const key = car + ':' + position
    if (!Number.isInteger(car) || car < 0 || car >= cars.length) report('invalid-manual-seat', `手动填写的 ${name} 不在任何一辆车内。`)
    else if (!configured.has(position)) report('invalid-position', `第${car + 1}车包含无效位置 ${position}。`)
    else if (manualKeys.has(key) || cars[car].assignments.some((item) => item.position === position)) {
      report('duplicate-position', `第${car + 1}车重复分配位置 ${position}。`)
    }
    if (!name.trim()) report('invalid-manual-seat', `第${car + 1}车 ${position} 号的手动填写为空。`)
    manualKeys.add(key)
  }

  const inventoryClaims = new Map<string, Set<number>>()
  if (inventorySix.length > INVENTORY_SIX_CAPACITY || (inventorySix.length && !settings.prioritizeSix)) {
    report('inventory-limit', `额外库存${PRIORITY_POSITION}号未启用或超过3份。`)
  }
  for (const { participantId, position, claimIndex } of inventorySix) {
    if (position !== PRIORITY_POSITION || !Number.isInteger(claimIndex) || people.get(participantId)?.positions[claimIndex] !== PRIORITY_POSITION) {
      report('invalid-inventory-claim', `额外库存须对应原始${PRIORITY_POSITION}号认领。`)
      continue
    }
    const claims = inventoryClaims.get(participantId) ?? new Set<number>()
    if (claims.has(claimIndex) || placed.get(participantId)?.has(claimIndex)) {
      report('reused-claim', `同一份${PRIORITY_POSITION}号认领被重复使用。`)
    }
    claims.add(claimIndex)
    inventoryClaims.set(participantId, claims)
  }

  for (const [id, claims] of placed) {
    const p = people.get(id)!
    for (const group of claimGroups(p)) {
      const used = group.filter((index) => claims.has(index))
      if (!used.length) continue
      if (requiredClaims(p, group, demand).some((index) => !claims.has(index) && !inventoryClaims.get(id)?.has(index))) {
        report('incomplete-group', `${p.nickname} 的组合缺少不得舍弃的位置。`)
      }
    }
  }
  if (checkFairness && !issues.length) {
    const hot = (pos: string) => demand.temperatures.get(pos) === 'hot' && !(demand.sixMode === 'secondary' && pos === PRIORITY_POSITION)
    const stats = participants.map((p, order) => {
      const indices = new Set([...placed.get(p.id)?.keys() ?? [], ...inventoryClaims.get(p.id) ?? []])
      const seats = [...indices].map(i => p.positions[i])
      const secondary = (pos: string) => demand.sixMode === 'secondary' && pos === PRIORITY_POSITION
      const fullSeats = [...placed.get(p.id) ?? []].filter(([, j]) => cars[j].assignments.length === settings.positions.length)
        .map(([i]) => p.positions[i])
      const fullCount = fullSeats.filter(hot).length + (hot('6') ? inventoryClaims.get(p.id)?.size ?? 0 : 0)
      const cold = fullSeats.filter(pos => !secondary(pos) && demand.temperatures.get(pos) === 'cold').length
      const total = cold + p.positions.filter(secondary).length
      return { p, order, fullCount, indices, cold, total, stage: total ? 2 : 4, count: seats.filter(hot).length }
    })
    const owners = new Map(stats.map(row => [row.p.id, row]))
    const fullCars = cars.filter(c => c.assignments.length === settings.positions.length)
    for (const tail of cars) {
      if (fullCars.includes(tail)) continue
      for (const a of tail.assignments) {
        if (a.claimIndex === null) continue
        const x = owners.get(a.participantId)!
        for (const full of fullCars) {
          const b = full.assignments.find(item => item.position === a.position)!
          const y = owners.get(b.participantId)!
          if (x === y) continue
          const priority = hot(a.position)
            ? y.stage - x.stage || (x.total && (y.fullCount - x.fullCount - 1 || x.total - y.total || x.cold - y.cold)) || y.order - x.order
            : y.order - x.order
          if (priority <= 0 && b.claimIndex !== null) continue
          const trial = cars.map(c => c !== full && c !== tail ? c : {
            assignments: c.assignments.map(item => item === a ? b : item === b ? a : item),
          })
          if (validateArrangement(participants, settings, trial, plannedTotal, inventorySix, manualSeats, false).valid) {
            report('full-priority', `${x.p.nickname} 的 ${a.position} 号应优先于 ${y.p.nickname} 进入满车。`)
            break
          }
        }
      }
    }
    for (const [car, { assignments }] of [...cars, { assignments: inventorySix }].entries()) {
      for (const seat of assignments) {
        if (seat.claimIndex === null || !hot(seat.position)) continue
        const donor = owners.get(seat.participantId)!
        for (const receiver of stats) {
          if (receiver === donor) continue
          const same = receiver.stage === donor.stage
          if (receiver.stage === 4) {
            if (!same || receiver.order > donor.order) continue
          } else if (donor.stage !== 4) {
            // Compare the recipient's next turn with the donor's last turn.
            const priority = receiver.total - donor.total || receiver.cold - donor.cold ||
              donor.order - receiver.order
            const first = car === cars.length || fullCars.includes(cars[car])
            const next = (first ? receiver.fullCount : receiver.count - receiver.fullCount) + 1
            const last = first ? donor.fullCount : donor.count - donor.fullCount
            if (next > last || (next === last && priority < 0)) continue
          }
          const possible = receiver.p.positions.some((pos, i) => {
            if (pos !== seat.position || receiver.indices.has(i)) return false
            const replacement = { ...seat, participantId: receiver.p.id, claimIndex: i }
            if (car === cars.length) {
              const stock = inventorySix.map(a => a === seat ? { ...a, participantId: receiver.p.id, claimIndex: i } : a)
              return validateArrangement(participants, settings, cars, plannedTotal, stock, manualSeats, false).valid
            }
            const trial = cars.slice()
            trial[car] = { assignments: assignments.map(a => a === seat ? replacement : a) }
            if (validateArrangement(participants, settings, trial, plannedTotal, inventorySix, manualSeats, false).valid) return true
            // Also check moving the receiver's existing bundle to the donor's car.
            // Exchange only occupied pairs so the full-car count cannot drop.
            const group = claimGroups(receiver.p).find(indices => indices.includes(i))!
            const anchor = group.map(k => placed.get(receiver.p.id)?.get(k)).find(j => j !== undefined)
            if (anchor !== undefined && anchor !== car) {
              const source = cars[anchor].assignments
              const bundle = source.filter(a => a.participantId === receiver.p.id &&
                a.claimIndex !== null && group.includes(a.claimIndex))
              const other = trial[car].assignments
              if (bundle.every(a => other.some(b => a.position === b.position))) {
                trial[car] = { assignments: other.map(a => bundle.find(b => b.position === a.position) ?? a) }
                trial[anchor] = { assignments: source.map(a => bundle.includes(a)
                  ? other.find(b => b.position === a.position)! : a) }
                if (validateArrangement(participants, settings, trial, plannedTotal, inventorySix, manualSeats, false).valid) return true
              }
            }
            // A receiver may be anchored in another car. Swap the displaced
            // claim back into the donor's slot, retaining both occupancies.
            return cars.some((other, j) => {
              if (j === car) return false
              const displaced = other.assignments.find(a => a.position === pos)
              if (!displaced) return false
              const swapped = cars.slice()
              swapped[car] = { assignments: assignments.map(a => a === seat ? displaced : a) }
              swapped[j] = { assignments: other.assignments.map(a => a === displaced ? replacement : a) }
              return validateArrangement(participants, settings, swapped, plannedTotal, inventorySix, manualSeats, false).valid
            })
          })
          if (!possible) continue
          report(same && donor.stage < 4 ? 'round-fairness' : 'priority-skip',
            `${donor.p.nickname} 的 ${seat.position} 号可让给 ${receiver.p.nickname}，不影响满车数。`)
          break
        }
      }
    }
  }
  return { valid: issues.length === 0, issues, summary }
}
