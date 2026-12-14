import { useRef, useState } from 'react'
import { fetchRepairChallenge, submitRepairOrder, type RepairChallenge } from '../lib/api/repair'
import { validateRepairForm, type RepairFormErrors, type RepairFormValues } from '../lib/utils/formValidation'
import { AlertCircle, CheckCircle2 } from 'lucide-react'

const EMPTY: RepairFormValues = {
  name: '',
  studentNumber: '',
  computer: '',
  description: '',
  mobilephone: '',
  qqNumber: ''
}

const FIELDS: Array<{ key: keyof RepairFormValues; label: string; required?: boolean; placeholder: string; type?: string }> = [
  { key: 'name', label: '姓名', required: true, placeholder: '姓名' },
  { key: 'studentNumber', label: '学工号', required: true, placeholder: '学工号' },
  { key: 'computer', label: '电脑型号', placeholder: '电脑型号' },
  { key: 'description', label: '问题描述', required: true, placeholder: '问题描述' },
  { key: 'mobilephone', label: '手机号', placeholder: '手机号', type: 'tel' },
  { key: 'qqNumber', label: 'QQ 号', placeholder: 'QQ 号' }
]

export default function RepairForm() {
  const [values, setValues] = useState<RepairFormValues>(EMPTY)
  const [website, setWebsite] = useState('')
  const [touched, setTouched] = useState<Partial<Record<keyof RepairFormValues, boolean>>>({})
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState<{ id: number | string; createdAt: string } | null>(null)
  const [errorText, setErrorText] = useState('')
  const [captcha, setCaptcha] = useState<RepairChallenge | null>(null)
  const [captchaAnswer, setCaptchaAnswer] = useState('')
  const [captchaLoading, setCaptchaLoading] = useState(false)
  const [captchaHint, setCaptchaHint] = useState('请在填写验证码后重新提交')
  const captchaRef = useRef<HTMLInputElement>(null)

  const errors: RepairFormErrors = validateRepairForm(values)

  function setField(key: keyof RepairFormValues, value: string) {
    setValues(prev => ({ ...prev, [key]: value }))
  }

  async function refreshCaptcha(force = false) {
    if (captchaLoading || (submitting && !force)) return
    setCaptchaLoading(true)
    try {
      const data = await fetchRepairChallenge()
      setCaptcha({ token: data.token, question: data.question, expiresIn: data.expiresIn })
      setCaptchaAnswer('')
      requestAnimationFrame(() => captchaRef.current?.focus())
    } catch (e) {
      setErrorText((e as Error).message || '验证码加载失败，请稍后再试')
    } finally {
      setCaptchaLoading(false)
    }
  }

  function reset() {
    setValues(EMPTY)
    setWebsite('')
    setTouched({})
    setCaptcha(null)
    setCaptchaAnswer('')
    setCaptchaHint('请在填写验证码后重新提交')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (submitting) return
    setTouched({ name: true, studentNumber: true, computer: true, description: true, mobilephone: true, qqNumber: true })
    if (Object.keys(errors).length > 0) return
    if (captcha && !captchaAnswer.trim()) {
      setErrorText('请填写验证码')
      return
    }
    setSubmitting(true)
    setErrorText('')
    try {
      const payload: Record<string, string> = { ...values, website }
      if (captcha) {
        payload.captchaToken = captcha.token
        payload.captchaAnswer = captchaAnswer
      }
      const result = await submitRepairOrder(payload as never)
      reset()
      setSuccess(result)
    } catch (e) {
      const err = e as { code?: string; message?: string }
      // 先解除提交态：refreshCaptcha 的互斥依赖它，否则验证码不会重新拉取
      setSubmitting(false)
      if (err.code === 'captcha_required') {
        setCaptcha(null)
        setCaptchaAnswer('')
        setCaptchaHint(err.message || '请在填写验证码后重新提交')
        await refreshCaptcha(true)
      } else if (err.code === 'captcha_invalid') {
        setCaptchaAnswer('')
        await refreshCaptcha(true)
        setErrorText(err.message || '验证码不正确，请重新填写')
      } else {
        setErrorText(err.message || '服务似乎暂时不可用呢!')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      {success && (
        <div role="status" className="card mb-6 flex items-start gap-3 p-5">
          <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-[var(--color-ok)]" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-semibold text-[var(--color-ink)]">报修已提交</p>
            <p className="mt-1 text-[var(--color-ink-soft)]">
              单号 {success.id ? success.id : '（未记录）'}，提交时间 {success.createdAt}。服务部会尽快与你联系。
            </p>
          </div>
        </div>
      )}

      <form noValidate onSubmit={submit} className="card p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(field => {
            const showError = touched[field.key] && errors[field.key]
            const id = 'repair-' + field.key
            return (
              <div key={field.key} className={field.key === 'description' ? 'sm:col-span-2' : ''}>
                <label htmlFor={id} className="mb-1 block text-sm font-medium text-[var(--color-ink)]">
                  {field.label}
                  {field.required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
                </label>
                {field.key === 'description' ? (
                  <textarea
                    id={id}
                    rows={4}
                    className="field"
                    placeholder={field.placeholder}
                    value={values[field.key]}
                    aria-invalid={showError ? 'true' : undefined}
                    aria-describedby={showError ? `${id}-error` : undefined}
                    onChange={e => setField(field.key, e.target.value)}
                    onBlur={() => setTouched(prev => ({ ...prev, [field.key]: true }))}
                  />
                ) : (
                  <input
                    id={id}
                    type={field.type || 'text'}
                    className="field"
                    placeholder={field.placeholder}
                    value={values[field.key]}
                    aria-invalid={showError ? 'true' : undefined}
                    aria-describedby={showError ? `${id}-error` : undefined}
                    onChange={e => setField(field.key, e.target.value)}
                    onBlur={() => setTouched(prev => ({ ...prev, [field.key]: true }))}
                  />
                )}
                {showError && (
                  <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-[var(--color-danger)]">
                    {errors[field.key]}
                  </p>
                )}
              </div>
            )
          })}
        </div>

        <p className="mt-3 text-xs text-[var(--color-ink-muted)]">手机号和 QQ 号至少填写一个。</p>

        <div className="sr-only" aria-hidden="true">
          <label htmlFor="repair-website">网站</label>
          <input
            id="repair-website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={e => setWebsite(e.target.value)}
          />
        </div>

        {captcha && (
          <div className="mt-5 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-alt)] p-4">
            <p className="text-sm text-[var(--color-ink-soft)]">{captchaHint}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="rounded-lg bg-[var(--color-surface)] px-3 py-1.5 font-mono text-base font-semibold text-[var(--color-ink)]">
                {captcha.question}
              </span>
              <label htmlFor="captcha-answer" className="sr-only">验证码</label>
              <input
                id="captcha-answer"
                ref={captchaRef}
                className="field w-32"
                inputMode="numeric"
                placeholder="答案"
                value={captchaAnswer}
                onChange={e => setCaptchaAnswer(e.target.value)}
              />
              <button type="button" className="btn btn-secondary" onClick={() => refreshCaptcha()} disabled={captchaLoading}>
                {captchaLoading ? '加载中…' : '换一题'}
              </button>
            </div>
          </div>
        )}

        {errorText && (
          <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-[var(--color-danger)]">
            <AlertCircle size={16} aria-hidden="true" /> {errorText}
          </p>
        )}

        <div className="mt-6">
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? '提交中…' : '提交报修'}
          </button>
        </div>
      </form>
    </div>
  )
}
