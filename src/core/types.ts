export const DEFAULT_POSITIONS = ['1', '2', '3', '5', '6', '7', '8'] as const

export type Position = string
export type Temperature = 'hot' | 'cold' | 'balanced'
export type PreferenceOrder = 'chain-first' | 'combination-first' | 'fill-first'

export interface Participant {
  id: string
  sequence: string
  nickname: string
  originalClaim: string
  positions: Position[]
  note: string
  /** 可带: may take one extra seat. */
  canCarry: boolean
  /** 可多带: may take every empty seat needed to complete one car. */
  canFillCar: boolean
}

export interface Issue {
  code: string
  message: string
}

export interface ParseResult {
  title: string
  participants: Participant[]
  issues: (Issue & { line: number; raw: string })[]
}

export interface ArrangementSettings {
  positions: readonly Position[]
  /** Omit for automatic mode. */
  carCount?: number
  temperatures?: Readonly<Partial<Record<Position, Temperature>>>
  preferenceOrder?: PreferenceOrder
  localSearch?: boolean
}

export interface Assignment {
  participantId: string
  position: Position
  /** Index in Participant.positions. Null represents an extra carry. */
  claimIndex: number | null
}

export interface Car {
  assignments: Assignment[]
}

/** A name typed into an empty seat by hand; not part of the signup list. */
export interface ManualSeat {
  car: number
  position: Position
  name: string
}

export interface AllocationExplanation {
  awards: (Assignment & { stage: number; round: number; reason: string; nickname: string })[]
  rejected: (Assignment & { reason: string; nickname: string })[]
}
