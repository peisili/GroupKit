import type { ParseResult, Participant, Position } from './types.ts'
import { validatePositions } from './statistics.ts'

const numberedLine = /^\s*([0-9０-９]+)\s*[.．、)）]\s*(.*)$/u
const claimPattern = '(?:[0-9０-９]+|\\[[0-9０-９]+(?:\\s*[,，、]\\s*[0-9０-９]+)*\\])'
const suffix = '(?:\\s*可(?:拆|多?带))*'
const explicitClaim = new RegExp(`^(.*?)(?:\\s*[:：]\\s*|\\s+)(${claimPattern}${suffix})$`, 'u')
const adjacentBracket = new RegExp(`^(.*?)(\\[[^\\]]+\\]${suffix})$`, 'u')
const adjacentDigits = new RegExp(`^(.*[^0-9０-９])([0-9０-９]+${suffix})$`, 'u')
const claimValue = new RegExp(`^(${claimPattern})(${suffix})$`, 'u')

function digits(value: string): string {
  return value.replace(/[０-９]/gu, (digit) => String(digit.charCodeAt(0) - 0xff10))
}

export function parseClaim(value: string, positions: readonly Position[]) {
  const trimmed = value.trim()
  const noteMatch = trimmed.match(/\s*(?:（([^（）]*)）|\(([^()]*)\))$/u)
  const main = noteMatch ? trimmed.slice(0, noteMatch.index).trim() : trimmed
  const note = noteMatch?.[1] ?? noteMatch?.[2] ?? ''
  if (!main) {
    return noteMatch ? undefined : { positions: [], note, canCarry: false, canFillCar: false }
  }
  const match = main.match(claimValue)
  if (!match) return undefined
  const numberText = digits(match[1])
  const requested = numberText.startsWith('[')
    ? numberText.slice(1, -1).split(/\s*[,，、]\s*/u)
    : [...numberText]
  if (requested.some((position) => !positions.includes(position))) return undefined
  const canFillCar = match[2].includes('可多带')
  return {
    positions: requested,
    note,
    canCarry: !canFillCar && match[2].includes('可带'),
    canFillCar,
  }
}

export function parseChain(text: string, positions: readonly Position[]): ParseResult {
  validatePositions(positions)
  const result: ParseResult = { title: '', participants: [], issues: [] }
  const title: string[] = []
  let started = false

  text.split(/\r?\n/u).forEach((raw, index) => {
    const line = index + 1
    const trimmed = raw.trim()
    if (!trimmed) return
    const issue = (code: string, message: string) => result.issues.push({ code, message, line, raw })
    const match = trimmed.match(numberedLine)
    if (!match) {
      if (started) issue('unrecognized-line', '请确认这一行是否属于上一位参与者。')
      else if (!/^#\s*接[龙龍]$/u.test(trimmed)) title.push(trimmed)
      return
    }
    started = true
    const [, sequence, body] = match
    const participant: Participant = {
      id: `line-${line}`, sequence, nickname: body, originalClaim: '',
      positions: [], note: '', canCarry: false, canFillCar: false,
    }
    result.participants.push(participant)
    if (!body) {
      issue('missing-nickname', '请补充昵称。')
      return
    }

    const note = body.match(/\s*(?:（[^（）]*）|\([^()]*\))$/u)
    const main = note ? body.slice(0, note.index).trimEnd() : body
    const explicit = main.match(explicitClaim) ?? main.match(adjacentBracket)
    // Match the entire trailing run before checking position validity. Never
    // salvage only the valid tail of a nickname such as 小林2026.
    const parts = explicit ?? (/\[[^\]]*$/u.test(main) ? null : main.match(adjacentDigits))
    if (!parts) {
      if (/[0-9０-９]$|\s+[0-9０-９]|可(?:拆|多?带)|[:：]\s*\S+$|\[/u.test(main)) {
        issue('ambiguous-claim', '请确认昵称和认领的边界，并用空格或冒号分隔。')
      }
      return
    }

    const originalClaim = parts[2] + (note?.[0] ?? '')
    const claim = parseClaim(originalClaim, positions)
    if (!explicit && !claim) {
      issue('ambiguous-claim', '末尾数字包含无效位置，请确认昵称和认领的边界。')
      return
    }
    participant.nickname = explicit ? parts[1].trim() : parts[1].replace(/[、，,.．。：:\s]+$/u, '')
    participant.originalClaim = originalClaim
    if (!participant.nickname) issue('missing-nickname', '请补充昵称。')
    else if (!claim) issue('invalid-claim', '认领包含不在位置集合中的编号或格式无法识别。')
    else Object.assign(participant, claim)
  })

  result.title = title.join('\n')
  return result
}
