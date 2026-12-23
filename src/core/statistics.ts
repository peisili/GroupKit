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
  const canFillCar = active.some((p) => p.canFillCar)
  let totalClaims = 0
  for (const p of active) {
    totalClaims += p.positions.length
    for (const position of p.positions) counts.set(position, counts.get(position)! + 1)
  }

  const minSupply = Math.min(...counts.values())
  let low = 0
  // One 可多带 person takes at most one seat per position, all in a single car next to their own claim.
  const extraSeats = carryCount + (canFillCar ? positions.length - 1 : 0)
  let high = Math.floor((totalClaims + extraSeats) / positions.length)
  // Assumes every carrier can be seated where needed, so this is an upper bound.
  while (low < high) {
    const candidate = Math.ceil((low + high) / 2)
    const deficit = [...counts.values()].reduce((sum, count) =>
      sum + Math.max(0, candidate - count - (canFillCar ? 1 : 0)), 0)
    if (deficit <= carryCount) low = candidate
    else high = candidate - 1
  }

  const target = carCount ?? plannedTotal ?? Math.min(totalClaims + extraSeats, low + 1)
  // Buying fewer cars than the claims could fill must not turn every cold position hot.
  // Extra seats are left out, so nobody's 可带 or 可多带 changes how others are treated.
  const natural = minSupply + (totalClaims > minSupply * positions.length ? 1 : 0)
  const coldLimit = carCount === undefined ? target : Math.max(target, natural)
  const temperatures = new Map<Position, Temperature>()
  for (const [position, count] of counts) {
    const automatic = count > coldLimit ? 'hot' : 'cold'
    temperatures.set(position, settings.temperatures?.[position] ?? automatic)
  }

  return {
    counts, temperatures, target, totalClaims, carryCount,
    fullCarUpperBound: low,
    participantCount: participants.length,
    activeCount: active.length,
    limitingPositions: positions.filter((p) => counts.get(p) === minSupply || counts.get(p)! < target),
  }
}

export type Demand = ReturnType<typeof analyzeDemand>
