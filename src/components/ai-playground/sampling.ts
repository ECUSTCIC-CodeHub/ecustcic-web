import { SAMPLING_PARAMS, SEED_RANGE } from '../../lib/api/aiPlayground'
import type { SamplingParam } from './types'

const SAMPLING_META: Record<string, Omit<SamplingParam, 'key' | 'min' | 'max' | 'integer'>> = {
  temperature: { label: 'Temperature', type: 'range', step: 0.1, decimals: 1, help: '控制输出的随机性和创造性，越高越发散' },
  topP: { label: 'Top P', type: 'range', step: 0.01, decimals: 2, help: '核采样，控制词汇选择的多样性' },
  frequencyPenalty: { label: 'Frequency Penalty', type: 'range', step: 0.1, decimals: 1, help: '频率惩罚，减少重复词汇的出现' },
  presencePenalty: { label: 'Presence Penalty', type: 'range', step: 0.1, decimals: 1, help: '存在惩罚，鼓励讨论新话题' },
  maxTokens: { label: 'Max Tokens', type: 'number', step: 1, placeholder: '不填则不限制', help: '单次回复的最大长度' },
  seed: { label: 'Seed', type: 'number', step: 1, placeholder: '可选', help: '相同种子下回复更可复现，并非所有模型支持' }
}

export const SAMPLING_PARAMS_UI: SamplingParam[] = [
  ...SAMPLING_PARAMS.map(param => ({
    ...SAMPLING_META[param.key],
    key: param.key,
    min: param.min,
    max: param.max,
    integer: 'integer' in param ? Boolean(param.integer) : false
  })),
  { ...SAMPLING_META.seed, key: 'seed', min: SEED_RANGE[0], max: SEED_RANGE[1], integer: true }
]
