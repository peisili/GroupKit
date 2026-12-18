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
    report('inventory-limit', '额外库存6号未启用或超过3份。')
  }
  for (const { participantId, position, claimIndex } of inventorySix) {
    if (position !== '6' || !Number.isInteger(claimIndex) || people.get(participantId)?.positions[claimIndex] !== '6') {
      report('invalid-inventory-claim', '额外库存须对应原始6号认领。')
      continue
    }
    const claims = inventoryClaims.get(participantId) ?? new Set<number>()
    if (claims.has(claimIndex) || placed.get(participantId)?.has(claimIndex)) {
      report('reused-claim', '同一份6号认领被重复使用。')
    }
    claims.add(claimIndex)
    inventoryClaims.set(participantId, claims)
  }

  for (const [id, claims] of placed) {
    const p = people.get(id)!
    if (p.splittable) continue
    for (const group of claimGroups(p)) {
      const used = group.filter((index) => claims.has(index))
      if (!used.length) continue
      if (requiredClaims(p, group, demand).some((index) => !claims.has(index) && !inventoryClaims.get(id)?.has(index))) {
        report('incomplete-group', `${p.nickname} 的组合缺少不得舍弃的位置。`)
      }
      if (!settings.allowOrdinaryAcrossCars && new Set(used.map((index) => claims.get(index))).size > 1) {
        report('split-group', `${p.nickname} 的普通组合跨车分配。`)
      }
    }
  }
  return { valid: issues.length === 0, issues, summary }
}
