export const DEFAULT_POSITIONS = ['1', '2', '3', '5', '6', '7', '8'] as const

export const PRIORITY_POSITION = '6'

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
  splittable: boolean
  canCarry: boolean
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
  allowOrdinaryAcrossCars?: boolean
  temperatures?: Readonly<Partial<Record<Position, Temperature>>>
  preferenceOrder?: PreferenceOrder
  localSearch?: boolean
  prioritizeSix?: boolean
}

export interface Assignment {
  participantId: string
  position: Position
  /** Index in Participant.positions. Null represents an extra carry. */
  claimIndex: number | null
}

export type InventorySix = Assignment & { position: typeof PRIORITY_POSITION; claimIndex: number }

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
