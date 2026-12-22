import { expect, it } from 'vitest'
import { arrange } from '../src/core/optimizer.ts'
import { parseChain } from '../src/core/parser.ts'
import { DEFAULT_POSITIONS as positions } from '../src/core/types.ts'
import { validateArrangement } from '../src/core/validator.ts'

function run(raw: string, carCount = 1, prioritizeSix = false) {
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const settings = { positions, carCount, prioritizeSix }
  const result = arrange(participants, settings)
  expect(result.validation.issues).toEqual([])
  expect(result.validation.summary.fullCount).toBe(carCount)
  const { awards, rejected } = result.explanation
  const assigned = [...result.cars.flatMap(c => c.assignments), ...result.inventorySix]
  expect(assigned.length + rejected.length).toBe(result.demand.totalClaims)
  for (const a of awards) expect(assigned).toContainEqual({
    participantId: a.participantId, position: a.position, claimIndex: a.claimIndex,
  })
  const rounds = (stage: number) => awards.filter(a => a.stage === stage).map(a => a.nickname + a.round)
  return { ...result, participants, settings, rounds, awards, rejected }
}

it('A shares six hot seats among five cold contributors, keeping each combination together', () => {
  const r = run(`#接龙
分轮测试
1. S 1
2. A 5123
3. B 5123
4. C 6123
5. D 6123
6. E 7123
7. F 7
8. G 8
9. H 8`, 2)
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1', 'A2'])
  expect(r.awards).toHaveLength(6)
  expect(r.rejected).toContainEqual(expect.objectContaining({ nickname: 'S', reason: expect.stringContaining('占用') }))
  for (const p of r.participants.slice(1)) {
    expect(r.cars.filter(c => c.assignments.some(a => a.participantId === p.id))).toHaveLength(1)
  }
})

it('B exchanges X to seat 2 so Y wins in the same round', () => {
  const r = run(`#接龙
带6测试
1. Y 61
2. Z 62
3. X 512
4. P 3
5. Q 7
6. R 8`, 1, true)
  expect(r.rounds(2)).toEqual(['X1', 'Y1'])
  expect(r.awards.filter(a => a.stage === 2).map(a => a.position)).toEqual(['2', '1'])
  expect(r.rounds(1).sort()).toEqual(['Y1', 'Z1'])
  expect(r.inventorySix).toHaveLength(1)
})

it('C distributes 2+2 and the independent validator rejects 3+1', () => {
  const r = run(`#接龙
分轮对照
1. A 5123
2. B 61237
3. C 1237
4. P 8`)
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'A2', 'B2'])
  const a = r.participants[0]
  const assignments = r.cars[0].assignments.map(seat => a.positions.includes(seat.position)
    ? { ...seat, participantId: a.id, claimIndex: a.positions.indexOf(seat.position) } : seat)
  expect(validateArrangement(r.participants, r.settings, [{ assignments }]).issues.map(i => i.code))
    .toContain('round-fairness')
})

it('D counts scarce normal and extra sixes as first-round hot seats', () => {
  const r = run(`#接龙
库存不足
1. A 561
2. B 761
3. C 861
4. D 361
5. E 261`, 1, true)
  expect(r.inventorySix).toHaveLength(3)
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1'])
  expect(r.awards.filter(a => a.position === '6')).toHaveLength(4)
  expect(r.rounds(3)).toEqual([])
  const sparse = run('1. A 61\n2. B 23578', 1, true)
  expect(sparse.inventorySix).toEqual([])
})

it('treats an exactly sufficient six as a normal cold contribution', () => {
  const r = run('1. S 1\n2. A 61\n3. P 23578', 1, true)
  expect(r.demand.sixMode).toBe('cold')
  expect(r.rounds(2)).toEqual(['A1'])
  expect(r.rounds(3)).toEqual([])
})

it('shares in the unified round in order up to the stock boundary', () => {
  const r = run('1. A 6123\n2. B 6123\n3. C 6123\n4. D 6123\n5. P 578', 1, true)
  expect(r.demand.sixMode).toBe('secondary')
  expect(r.rounds(1).sort()).toEqual(['A1', 'B1', 'C1', 'D1'])
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'C1'])
})

it('uses chain order for all hot claims above the stock boundary without six priority', () => {
  const r = run('1. A 6123\n2. B 6123\n3. C 6123\n4. D 6123\n5. E 6123\n6. P 578', 1, true)
  expect(r.demand.sixMode).toBe('hot')
  expect(r.rounds(4)).toEqual(['A1', 'A1', 'A1', 'A1', 'B1', 'C1', 'D1'])
  expect(r.rejected.filter(a => a.nickname === 'E')).toHaveLength(4)
})

it('exchanges the first choice to protect a later unique option', () => {
  const r = run('1. A 512\n2. B 61\n3. C 2\n4. P 378')
  expect(r.awards.map(a => a.nickname + a.position)).toEqual(['A2', 'B1'])
})

it('lets the first stage-four claimant take all feasible seats', () => {
  expect(run('1. A 123\n2. B 123\n3. C 5678').rounds(4)).toEqual(['A1', 'A1', 'A1'])
})

it('matches exhaustive owner enumeration for every pair of nonempty hot subsets', () => {
  const subset = (mask: number) => [...'123'].filter((_, i) => mask & (1 << i)).join('')
  for (let a = 1; a < 8; a++) for (let b = 1; b < 8; b++) {
    const claims = [subset(a), subset(b), '123', '123']
    const result = run('1. A 5' + claims[0] + '\n2. B 6' + claims[1] + '\n3. C 123\n4. D 123\n5. P 78')
    let best = ''
    let expected: number[] = []
    function enumerate(owners: number[]) {
      if (owners.length < 3) {
        claims.forEach((claim, id) => {
          if (claim.includes(String(owners.length + 1))) enumerate([...owners, id])
        })
        return
      }
      const counts = claims.map((_, i) => owners.filter(x => x === i).length)
      let rank = ''
      for (let k = 1; k <= 3; k++) {
        const x = Number(counts[0] >= k), y = Number(counts[1] >= k)
        rank += [x, y].join('')
      }
      rank += counts.slice(2).join('')
      if (rank > best) { best = rank; expected = counts }
    }
    enumerate([])
    expect(result.participants.slice(0, 4).map(p => result.awards.filter(x => x.participantId === p.id).length))
      .toEqual(expected)
  }
})

it('uses one contribution order in each of two rounds', () => {
  const r = run('1. A 51237\n2. B 61237\n3. C 6\n4. P 8', 1, true)
  expect(r.awards.filter(a => a.stage > 1).map(a => [a.nickname, a.stage, a.round]))
    .toEqual([['A', 2, 1], ['B', 2, 1], ['A', 2, 2], ['B', 2, 2]])
})

it('does not give cold priority for a carried seat', () => {
  const { participants } = parseChain('1. S 1\n2. A 12可带\n3. B 2\n4. P 3567', positions)
  const r = arrange(participants, { positions, carCount: 1 })
  expect(r.validation.summary.fullCount).toBe(1)
  expect(r.explanation.awards.map(a => [a.nickname, a.stage])).toEqual([['S', 4], ['A', 4], ['A', 5]])
  expect(r.cars[0].assignments.find(a => a.position === '8')?.claimIndex).toBeNull()
})

const workload = ['5123', '6123', '7123', '8123', '1', '2', '3', '51', '62', '73']
function roster(size: number) {
  return parseChain(Array.from({ length: size }, (_, i) =>
    `${i + 1}. 人${i} ${workload[i % workload.length]}`).join('\n'), positions).participants
}

it.each([30, 60])('keeps every cold round and keeps the earliest 5 in a full car for %i people', size => {
  const participants = roster(size)
  const result = arrange(participants, { positions })
  expect(result.validation.issues).toEqual([])
  expect(result.validation.summary).toMatchObject({ fullCount: size / 10, tailMissing: ['8'] })
  const contributors = participants.filter((_, i) => i % 10 === 3).map(p => p.id)
  for (const round of [1, 2, 3]) {
    expect(result.explanation.awards.filter(a => a.stage === 2 && a.round === round)
      .map(a => a.participantId)).toEqual(contributors)
  }
  expect(result.cars.at(-1)!.assignments.filter(a => a.participantId === participants[0].id)
    .map(a => a.position)).toEqual(['1', '2', '3'])
  expect(result.cars.slice(0, -1).flatMap(c => c.assignments)).toContainEqual(
    expect.objectContaining({ participantId: participants[0].id, position: '5' }))
  expect(result.objectives.completeGroups).toBe(size / 10)
})

it('detects a stage-four skip that requires exchanging the existing 5 first', () => {
  const participants = roster(30)
  const cars = [[3, 3, 3, 0, 1, 2, 3], [13, 13, 13, 7, 8, 9, 13],
    [23, 23, 23, 10, 11, 12, 23], [4, 5, 6, 17, 18, 19]].map(row => ({
    assignments: row.map((id, i) => ({
      participantId: participants[id].id, position: positions[i],
      claimIndex: participants[id].positions.indexOf(positions[i]),
    })),
  }))
  const result = validateArrangement(participants, { positions }, cars)
  expect(result.issues).toContainEqual(expect.objectContaining({ code: 'priority-skip' }))
})

it('E1 orders 36 > 66 > 3 > 6 even when the chain is reversed', () => {
  const raw = '1. D 61\n2. C 31\n3. B 661\n4. A 361\n5. P 2578\n6. Q 2578'
  const two = run(raw, 2, true)
  expect(two.rounds(2)).toEqual(['A1', 'B1'])
  expect(run(raw + '\n7. R 23578', 3, true).rounds(2)).toEqual(['A1', 'B1', 'C1'])
  // Earlier D with one secondary contribution must not displace A.
  const wrong = two.cars.map(c => ({ assignments: c.assignments.map(a =>
    a.position === '1' && a.participantId === two.participants[3].id
      ? { ...a, participantId: two.participants[0].id, claimIndex: 1 } : a) }))
  expect(validateArrangement(two.participants, two.settings, wrong, 2, two.inventorySix).issues)
    .toContainEqual(expect.objectContaining({ code: 'round-fairness' }))
})

it('E2 keeps a two-cold contributor to one hot award per round', () => {
  const r = run('1. A 3512\n2. B 712\n3. P 68')
  expect(r.rounds(2)).toEqual(['A1', 'B1'])
})

it('E3 fills two cars by splitting overlapping cold pairs and respects contribution order', () => {
  const raw = '1. A 3561\n2. B 328\n3. C 528\n4. D 71\n5. E 71\n6. F 8\n7. G 6可带\n8. H 6'
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const settings = { positions, carCount: 2, prioritizeSix: true }
  const r = arrange(participants, settings)
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(2)
  expect(r.explanation.awards.filter(a => a.stage === 2).map(a => a.nickname)).toEqual(['A', 'B', 'C', 'D'])
  expect(r.objectives.splits).toBe(1)
})

it('E4 gives four secondary copies priority over three real cold copies', () => {
  const r = run('1. A 333111\n2. B 6666111\n3. P 2578\n4. Q 2578\n5. R 2578', 3, true)
  expect(r.rounds(2)).toEqual(['B1', 'A1', 'B2'])
  expect(r.rounds(1)).toHaveLength(4)
})

const regressionChain = `#接龙
回归测试
1. PA
2. PB 12567
3. PC 8
4. PD 12567
5. PE 126
6. PF 7
7. PG 15
8. PH 1
9. PI 5
10. PJ 2
11. PK 78
12. PL 5
13. PM 15
14. PN 27
15. PO 3
16. PP 7
17. PQ 8
18. PR 16
19. PS 167
20. PT 127
21. PU 2357
22. PV 33`

it('shares 16 hot seats across rounds on the real automatic four-car chain', () => {
  const { participants, issues } = parseChain(regressionChain, positions)
  expect(issues).toEqual([])
  expect(participants[0]).toMatchObject({ nickname: 'PA', positions: [] })
  const r = arrange(participants, { positions, prioritizeSix: true })
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary).toMatchObject({ label: '4车🌧️68', fullCount: 3 })
  const seats = r.cars.flatMap(c => c.assignments)
  const names = new Map(participants.map(p => [p.id, p.nickname]))
  const hot = (name: string) => seats.filter(a => names.get(a.participantId) === name &&
    '1257'.includes(a.position)).map(a => a.position).sort().join('')
  expect([hot('PB'), hot('PD')].sort()).toEqual(['125', '257'])
  expect([hot('PU'), hot('PS'), hot('PE'), hot('PR'), hot('PK'), hot('PG'), hot('PF')])
    .toEqual(['257', '17', '12', '1', '7', '5', ''])
  expect(r.inventorySix).toHaveLength(2)
  const full = r.cars.slice(0, 3).flatMap(c => c.assignments)
  const owners = (pos: string) => full.filter(a => a.position === pos).map(a => names.get(a.participantId)).sort()
  expect(owners('3')).toEqual(['PO', 'PU', 'PV'])
  expect(owners('8')).toEqual(['PC', 'PK', 'PQ'])
  expect(full.filter(a => '1257'.includes(a.position)).map(a => names.get(a.participantId)).sort())
    .toEqual(['PB', 'PB', 'PD', 'PD', 'PE', 'PE', 'PK', 'PR', 'PS', 'PS', 'PU', 'PU'])
  expect(r.cars[3].assignments.find(a => a.position === '3')?.claimIndex).toBe(1)
  expect([...seats, ...r.inventorySix].filter(a => a.position === '6').map(a => names.get(a.participantId)).sort())
    .toEqual(['PB', 'PD', 'PE', 'PR', 'PS'])
  const round = (k: number) => r.explanation.awards.filter(a => a.stage === 2 && a.round === k).map(a => a.nickname)
  expect(round(1)).toEqual(['PK', 'PU', 'PB', 'PD', 'PE', 'PR', 'PS'])
  expect(round(2)).toEqual(['PU', 'PB', 'PD', 'PE', 'PS'])
  expect(round(3)).toEqual(['PU', 'PB', 'PD'])
  expect(round(4)).toEqual([])
  expect(r.objectives.splits).toBe(3)
  expect(r.cars[3].assignments.filter(a => '1257'.includes(a.position)).map(a => names.get(a.participantId)).sort())
    .toEqual(['PB', 'PD', 'PG', 'PU'])
})

it('rejects swapping a full-car contributor with an earlier ordinary tail claimant', () => {
  const settings = { positions: ['1', '2'], carCount: 2 }
  const { participants } = parseChain('1. A 1\n2. B 12\n3. C 1', settings.positions)
  const r = arrange(participants, settings)
  expect(r.validation.issues).toEqual([])
  const [first, tail] = r.cars.map(c => c.assignments)
  expect([first[0].participantId, tail[0].participantId]).toEqual([participants[1].id, participants[0].id])
  const wrong = [{ assignments: [tail[0], first[1]] }, { assignments: [first[0]] }]
  expect(validateArrangement(participants, settings, wrong).issues.map(i => i.code)).toContain('full-priority')
})

it('uses only full cold claims for priority across two fixed tails', () => {
  const settings = { positions: ['1', '2', '3'], carCount: 3 }
  const { participants } = parseChain('1. A 1\n2. B 12\n3. C 12\n4. D 1\n5. E 3', settings.positions)
  const r = arrange(participants, settings)
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(1)
  const [winner, ...tails] = r.cars.map(c => c.assignments.find(a => a.position === '1')?.participantId)
  expect(winner).toBe(participants[1].id)
  expect(tails.sort()).toEqual([participants[0].id, participants[2].id])
  expect(r.explanation.awards.map(a => [a.nickname, a.stage])).toEqual([['B', 2], ['A', 4], ['C', 4]])
})

it('rejects the original four-car allocation for skipping PS and PU', () => {
  const { participants } = parseChain(regressionChain, positions)
  // Columns follow the normal 1, 2, 3, 5, 6, 7, 8 order. PV has two copies of 3.
  const cars = [
    ['PB', 'PB', 'PO', 'PB', 'PB', 'PB', 'PC'],
    ['PR', 'PU', 'PU', 'PU', 'PR', 'PK', 'PK'],
    ['PE', 'PE', 'PV', 'PG', 'PE', 'PS', 'PQ'],
    ['PD', 'PD', 'PV', 'PD', 'PD', 'PD'],
  ].map((row, car) => ({ assignments: row.map((name, i) => {
    const p = participants.find(person => person.nickname === name)!
    return { participantId: p.id, position: positions[i],
      claimIndex: name === 'PV' ? car - 2 : p.positions.indexOf(positions[i]) }
  }) }))
  const stock = [{ participantId: participants.find(p => p.nickname === 'PS')!.id, position: '6' as const, claimIndex: 1 }]
  const settings = { positions, prioritizeSix: true }
  expect(validateArrangement(participants, settings, cars, 4, stock, [], false).valid).toBe(true)
  const check = validateArrangement(participants, settings, cars, 4, stock)
  expect(check.summary.label).toBe('4车🌧️8')
  expect(check.valid).toBe(false)
  const messages = check.issues.filter(i => i.code === 'round-fairness').map(i => i.message)
  expect(messages).toEqual(expect.arrayContaining([expect.stringContaining('PS'), expect.stringContaining('PU')]))
})

it.each([true, false])('honours manual cold marks on a fixed two-car plan (带6优先 %s)', prioritizeSix => {
  const { participants } = parseChain(regressionChain, positions)
  const r = arrange(participants, { positions, carCount: 2, prioritizeSix, temperatures: { '3': 'cold', '8': 'cold' } })
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(2)
  const seats = (name: string) => r.cars.flatMap(c => c.assignments)
    .filter(a => participants.find(p => p.id === a.participantId)!.nickname === name).map(a => a.position).sort()
  expect(seats('PK')).toEqual(['7', '8'])
  expect(seats('PU')).toEqual(prioritizeSix ? ['2', '3', '5'] : ['2', '3', '5', '7'])
})

it('stays valid and reaches the best full-car count on random chains, including 可带', () => {
  let seed = 11
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % 9973 % n
  const pool = '1112225557776638'
  for (let i = 0; i < 300; i++) {
    const raw = Array.from({ length: 12 + next(20) }, (_, j) => {
      const claim = Array.from({ length: 1 + next(4) }, () => pool[next(pool.length)]).join('')
      return `${j + 1}. 甲${String.fromCharCode(0x4e00 + j)} ${claim}${next(6) ? '' : '可带'}`
    }).join('\n')
    const { participants } = parseChain(raw, positions)
    const settings = {
      positions, prioritizeSix: i % 2 === 0, ...(i % 3 ? {} : { carCount: 1 + next(4) }),
      ...(i % 5 ? {} : { temperatures: { '3': 'cold' as const, '8': 'cold' as const } }),
    }
    const r = arrange(participants, settings)
    expect(r.validation.issues, raw).toEqual([])
    if (!r.demand.carryCount) {
      expect(r.validation.summary.fullCount, raw).toBe(Math.min(r.demand.target, r.demand.fullCarUpperBound))
    }
  }
})
