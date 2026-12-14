export interface DetectSegment {
  text: string
  label: number
  conf: number
  order: number
  position: number[]
}

export interface DetectResult {
  status: string
  softmaxConfidence: number
  ratioConfidence: number
  labelsRatio: { human: number; ai: number; suspect: number }
  segments: DetectSegment[]
  usage: { totalTokens: number; makersTokens: number }
}

const DETECT_URL = '/api/ai-detect'

export async function detectText(text: string, isMerge = true): Promise<DetectResult> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 30000) : null

  try {
    let res: Response
    try {
      res = await fetch(DETECT_URL, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, isMerge }),
        signal: controller ? controller.signal : undefined
      })
    } catch {
      const timeout = controller && controller.signal.aborted
      const err = new Error(timeout ? '检测超时，请缩短文本后重试' : '网络异常，请稍后重试') as Error & { status?: number }
      err.status = 0
      throw err
    }

    const data = await res.json().catch(() => {
      if (controller && controller.signal.aborted) {
        const err = new Error('检测超时，请缩短文本后重试') as Error & { status?: number }
        err.status = 0
        throw err
      }
      return { ret: 1, msg: '响应解析失败' }
    })
    if (!data || !res.ok || data.ret !== 0 || !data.data) {
      const err = new Error((data && data.msg) || `检测失败 (${res.status})`) as Error & { status?: number }
      err.status = res.status
      throw err
    }
    return data.data as DetectResult
  } finally {
    if (timer) clearTimeout(timer)
  }
}
