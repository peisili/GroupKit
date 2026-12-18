import { PRIORITY_POSITION } from './types.ts'
import { INVENTORY_SIX_CAPACITY } from './inventory.ts'
import type { ArrangementSettings, Participant, Position, Temperature } from './types.ts'

// Fixed mode returns an explicit result for each purchased car, including empty ones.
const MAX_FIXED_CARS = 1_000

export function validatePositions(positions: readonly Position[]): void {
  if (!positions.length || new Set(positions).size !== positions.length
    || positions.some((position) => !/^[1-9][0-9]*$/u.test(position))) {
    throw new RangeError('位置集合须包含互不重复的正整数编号。')
  }
}

export function analyzeDemand(
  participants: readonly Participant[], settings: ArrangementSettings, plannedTotal?: number,
) {
  const { positions, carCount } = settings
  validatePositions(positions)
  if (carCount !== undefined && (!Number.isSafeInteger(carCount) || carCount < 1 || carCount > MAX_FIXED_CARS)) {
    throw new RangeError(`指定车数须为 1 至 ${MAX_FIXED_CARS} 的整数。`)
  }
  if (new Set(participants.map(({ id }) => id)).size !== participants.length
    || participants.some((p) => !p.id || !p.nickname.trim()
      || p.positions.some((position) => !positions.includes(position)))) {
    throw new RangeError('请确认参与者昵称、唯一标识和认领编号。')
  }

  const counts = new Map(positions.map((position) => [position, 0]))
  const active = participants.filter((p) => p.positions.length > 0)
  const carryCount = active.filter((p) => p.canCarry).length
  let totalClaims = 0
  for (const p of active) {
    totalClaims += p.positions.length
    for (const position of p.positions) counts.set(position, counts.get(position)! + 1)
  }

  const minSupply = Math.min(...counts.values())
  let low = 0
  let high = Math.floor((totalClaims + carryCount) / positions.length)
  // A carry can cover one of the deficits, so this is an upper bound.
  while (low < high) {
    const candidate = Math.ceil((low + high) / 2)
    const deficit = [...counts.values()].reduce((sum, count) => sum + Math.max(0, candidate - count), 0)
    if (deficit <= carryCount) low = candidate
    else high = candidate - 1
  }

  const target = carCount ?? plannedTotal ?? Math.min(totalClaims + carryCount, low + 1)
  const temperatures = new Map<Position, Temperature>()
  for (const [position, count] of counts) {
    const automatic = count > target ? 'hot' : 'cold'
    temperatures.set(position, settings.temperatures?.[position] ?? automatic)
  }

  const sixCount = counts.get(PRIORITY_POSITION) ?? 0
  const sixMode = !settings.prioritizeSix ? 'off' : sixCount <= target ? 'cold'
    : sixCount <= target + INVENTORY_SIX_CAPACITY ? 'secondary' : 'hot'
  return {
    sixMode, counts, temperatures, target, totalClaims, carryCount,
    fullCarUpperBound: low,
    participantCount: participants.length,
    activeCount: active.length,
    splittableCount: active.filter((p) => p.splittable).length,
    limitingPositions: positions.filter((p) => counts.get(p) === minSupply || counts.get(p)! < target),
  }
}

export type Demand = ReturnType<typeof analyzeDemand>
