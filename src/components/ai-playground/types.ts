import type { ChatMessage } from '../../lib/api/aiPlayground'

export interface PlaygroundMessage extends ChatMessage {
  id: string
  images?: string[]
  reasoning?: string
  usage?: Record<string, unknown> | null
  ts?: number
}

export interface SamplingParam {
  key: string
  label: string
  type: 'range' | 'number'
  step: number
  decimals?: number
  placeholder?: string
  help: string
  min: number
  max: number
  integer: boolean
}
