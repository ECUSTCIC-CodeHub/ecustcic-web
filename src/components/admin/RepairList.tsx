import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  batchDeleteRepairOrders,
  batchUpdateRepairOrders,
  deleteRepairOrder,
  getRepairOrders,
  updateRepairOrder,
  type RepairOrder
} from '../../lib/api/repair'
import { getAdminToken, clearAdminToken } from '../../lib/api/adminAuth'
import { Search } from 'lucide-react'

const STATUS_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待处理' },
  { value: 'processing', label: '处理中' },
  { value: 'done', label: '已完成' }
]

const STATUS_TEXT: Record<string, string> = {
  pending: '待处理',
  processing: '处理中',
  done: '已完成'
}

const STATUS_CLASS: Record<string, string> = {
  pending: 'bg-[var(--color-warn-soft)] text-[var(--color-warn)]',
  processing: 'bg-[var(--color-brand-soft)] text-[var(--color-brand-dark)]',
  done: 'bg-[var(--color-ok-soft)] text-[var(--color-ok)]'
}

const DESC_LIMIT = 80
const NOTE_LIMIT = 500
const PAGE_SIZE = 50
const NOTICE_DURATION = 5000
const EXPORT_PAGE_SIZE = 200
const EXPORT_MAX_ROWS = 2000
const CSV_HEADER = ['提交时间', '姓名', '学工号', '电脑型号', '问题描述', '手机号', 'QQ', '状态', '处理备注', '完成时间']

function pad2(num: number) {
  return String(num).padStart(2, '0')
}

function dateString(date: Date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate())
}

function csvCell(value: unknown) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text) || /^\s+[=+\-@\t\r]/.test(text)) text = "'" + text
  if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"'
  return text
}

function downloadCsv(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function formatTime(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') return '—'
  let date: Date
  if (typeof value === 'number') {
    date = new Date(value < 1e12 ? value * 1000 : value)
  } else {
    const text = String(value).trim()
    if (/^\d+$/.test(text)) {
      const num = Number(text)
      date = new Date(num < 1e12 ? num * 1000 : num)
    } else {
      date = new Date(text)
    }
  }
  if (Number.isNaN(date.getTime())) return String(value)
  return (
    date.getFullYear() +
    '-' + pad2(date.getMonth() + 1) +
    '-' + pad2(date.getDate()) +
    ' ' + pad2(date.getHours()) +
    ':' + pad2(date.getMinutes())
  )
}

export default function RepairList() {
  const [items, setItems] = useState<RepairOrder[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [filterError, setFilterError] = useState('')
  const [status, setStatus] = useState('all')
  const [keywordInput, setKeywordInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<Record<string, string>>({})
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [batchStatus, setBatchStatus] = useState('pending')
  const [batchBusy, setBatchBusy] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<string | number | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [noteError, setNoteError] = useState('')

  const seqRef = useRef(0)
  const noticeTimerRef = useRef<number | null>(null)
  const keywordTimerRef = useRef<number | null>(null)

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(pageCount, Math.floor(offset / PAGE_SIZE) + 1)
  const hasDateRange = Boolean(dateFrom || dateTo)
  const hasFilter = status !== 'all' || keyword !== '' || hasDateRange
  const batchIdle = batchBusy === ''
  const canBatch = selectedIds.length > 0 && batchIdle
  const pageAllSelected = items.length > 0 && items.every(item => selectedIds.includes(Number(item.id)))
  const pageSomeSelected = !pageAllSelected && items.some(item => selectedIds.includes(Number(item.id)))

  const clearNotice = useCallback(() => {
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current)
      noticeTimerRef.current = null
    }
    setNotice('')
  }, [])

  const setNoticeText = useCallback((text: string) => {
    clearNotice()
    setActionError('')
    setNotice(text)
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null
      setNotice('')
    }, NOTICE_DURATION)
  }, [clearNotice])

  const reportAuthExpired = useCallback(() => {
    clearAdminToken()
    setError('登录状态已过期，请重新登录')
  }, [])

  const reportError = useCallback((e: unknown, fallback: string) => {
    const err = e as { status?: number; message?: string }
    if (err && err.status === 401) {
      reportAuthExpired()
      return
    }
    clearNotice()
    setActionError(fallback + '：' + (err?.message || '未知错误'))
  }, [clearNotice, reportAuthExpired])

  const load = useCallback(async (nextOffset?: number) => {
    const seq = ++seqRef.current
    setLoading(true)
    setError('')
    setFilterError('')
    try {
      const token = await getAdminToken()
      const data = await getRepairOrders({
        status,
        keyword,
        from: dateFrom,
        to: dateTo,
        limit: PAGE_SIZE,
        offset: nextOffset === undefined ? offset : nextOffset,
        token
      })
      if (seq !== seqRef.current) return
      setItems(data.orders || [])
      setTotal(Number(data.total) || 0)
    } catch (e) {
      if (seq !== seqRef.current) return
      const err = e as { status?: number; message?: string }
      if (err.status === 401) reportAuthExpired()
      else if (err.status === 400) setFilterError(err.message || '筛选条件有误')
      else setError(err.message || '加载失败')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [status, keyword, dateFrom, dateTo, offset, reportAuthExpired])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (keywordTimerRef.current) window.clearTimeout(keywordTimerRef.current)
    keywordTimerRef.current = window.setTimeout(() => {
      keywordTimerRef.current = null
      if (keyword === keywordInput) return
      setKeyword(keywordInput)
      setSelectedIds([])
      setOffset(0)
      seqRef.current += 1
      void load(0)
    }, 300)
    return () => {
      if (keywordTimerRef.current) window.clearTimeout(keywordTimerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keywordInput])

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    }
  }, [])

  const setBusyFor = (id: string | number, action: string) => setBusy(prev => ({ ...prev, [String(id)]: action }))
  const clearBusyFor = (id: string | number) =>
    setBusy(prev => {
      const next = { ...prev }
      delete next[String(id)]
      return next
    })

  function goPage(next: number) {
    const nextOffset = (next - 1) * PAGE_SIZE
    if (nextOffset === offset) return
    setSelectedIds([])
    setOffset(nextOffset)
    void load(nextOffset)
  }

  function changeStatus(value: string) {
    if (status === value) return
    setStatus(value)
    setSelectedIds([])
    setOffset(0)
    void load(0)
  }

  function onDateChange(nextFrom: string, nextTo: string) {
    if (nextFrom && nextTo && nextFrom > nextTo) setFilterError('起始日期不能晚于结束日期')
    else setFilterError('')
    setDateFrom(nextFrom)
    setDateTo(nextTo)
    setSelectedIds([])
    setOffset(0)
    void load(0)
  }

  function setQuickRange(days: number) {
    const now = new Date()
    const from = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000)
    onDateChange(dateString(from), dateString(now))
  }

  function clearDateRange() {
    onDateChange('', '')
  }

  function applyOrder(order: Partial<RepairOrder> | null) {
    if (!order || order.id === undefined || order.id === null) return
    setItems(prev => prev.map(item => (String(item.id) === String(order.id) ? { ...item, ...order } : item)))
  }

  async function onStatusChange(item: RepairOrder, next: string) {
    if (!next || next === item.status) return
    setBusyFor(item.id, 'status')
    try {
      const token = await getAdminToken()
      const order = await updateRepairOrder({ id: item.id, status: next }, token)
      applyOrder(order && order.id !== undefined ? order : { id: item.id, status: next })
      setNoticeText('状态已更新')
    } catch (e) {
      reportError(e, '更新状态失败')
    } finally {
      clearBusyFor(item.id)
    }
  }

  async function applyBatchStatus() {
    if (!canBatch) return
    const ids = selectedIds.slice()
    setBatchBusy('status')
    try {
      const token = await getAdminToken()
      const result = await batchUpdateRepairOrders({ ids, status: batchStatus }, token)
      const updated = result && result.updated !== undefined && result.updated !== null ? Number(result.updated) : ids.length
      const missing = result && Array.isArray(result.missing) ? result.missing.map(Number) : []
      if (missing.length) setSelectedIds(prev => prev.filter(id => !missing.includes(id)))
      await load()
      setNoticeText('已更新 ' + updated + ' 条' + (missing.length ? '，' + missing.length + ' 条已不存在' : ''))
    } catch (e) {
      reportError(e, '批量更新失败')
    } finally {
      setBatchBusy('')
    }
  }

  async function batchDelete() {
    if (!canBatch) return
    const ids = selectedIds.slice()
    if (!window.confirm('确认删除选中的 ' + ids.length + ' 条报修单吗？删除后不可恢复。')) return
    setBatchBusy('delete')
    try {
      const token = await getAdminToken()
      const result = await batchDeleteRepairOrders(ids, token)
      const deleted = result && result.deleted !== undefined && result.deleted !== null ? Number(result.deleted) : ids.length
      const missing = result && Array.isArray(result.missing) ? result.missing.map(Number) : []
      setSelectedIds(prev => prev.filter(id => !ids.includes(id)))
      cancelNote()
      await load()
      setNoticeText('已删除 ' + deleted + ' 条' + (missing.length ? '，' + missing.length + ' 条已不存在' : ''))
    } catch (e) {
      reportError(e, '批量删除失败')
    } finally {
      setBatchBusy('')
    }
  }

  async function collectForExport(token: string) {
    const wanted = new Set(selectedIds.map(Number))
    const collected: RepairOrder[] = []
    const found = new Set<number>()
    let scanned = 0
    let exportTotal = Infinity
    while (scanned < exportTotal && scanned < EXPORT_MAX_ROWS) {
      const data = await getRepairOrders({
        status,
        keyword,
        from: dateFrom,
        to: dateTo,
        limit: EXPORT_PAGE_SIZE,
        offset: scanned,
        token
      })
      const rows = data && Array.isArray(data.orders) ? data.orders : []
      const nextTotal = data && data.total !== undefined && data.total !== null ? Number(data.total) : scanned + rows.length
      if (Number.isFinite(nextTotal) && nextTotal >= 0) exportTotal = nextTotal
      if (rows.length === 0) break
      if (wanted.size) {
        rows.forEach(item => {
          const id = Number(item.id)
          if (!wanted.has(id) || found.has(id)) return
          found.add(id)
          collected.push(item)
        })
        if (found.size === wanted.size) break
      } else {
        if (exportTotal > EXPORT_MAX_ROWS) throw new Error('数据过多，请缩小筛选范围')
        collected.push(...rows)
      }
      scanned += rows.length
    }
    if (!wanted.size && exportTotal > EXPORT_MAX_ROWS) throw new Error('数据过多，请缩小筛选范围')
    return { rows: collected, missing: Math.max(0, wanted.size - found.size) }
  }

  function buildCsv(orders: RepairOrder[]) {
    const lines = [CSV_HEADER.map(csvCell).join(',')]
    orders.forEach(item => {
      lines.push([
        formatTime(item.createdAt),
        item.name || '',
        item.studentNumber || '',
        item.computer || '',
        item.description || '',
        item.mobilephone || '',
        item.qqNumber || '',
        STATUS_TEXT[item.status] || item.status || '未知',
        item.staffNote || '',
        formatTime(item.handledAt)
      ].map(csvCell).join(','))
    })
    return '\uFEFF' + lines.join('\r\n')
  }

  async function exportCsv() {
    if (!batchIdle) return
    setBatchBusy('export')
    clearNotice()
    setActionError('')
    try {
      const token = await getAdminToken()
      const { rows, missing } = await collectForExport(token)
      if (rows.length === 0) {
        setActionError('没有可导出的数据')
        return
      }
      downloadCsv(buildCsv(rows), '报修单-' + dateString(new Date()) + '.csv')
      setNoticeText('已导出 ' + rows.length + ' 条' + (missing ? '，另有 ' + missing + ' 条选中项不在导出范围' : ''))
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err.status === 401) reportAuthExpired()
      else {
        clearNotice()
        setActionError(err.message || '导出失败')
      }
    } finally {
      setBatchBusy('')
    }
  }

  function isEditingNote(item: RepairOrder) {
    return editingNoteId !== null && String(editingNoteId) === String(item.id)
  }

  function startNote(item: RepairOrder) {
    if (isEditingNote(item)) return
    setEditingNoteId(item.id)
    setNoteDraft(item.staffNote || '')
    setNoteError('')
  }

  function cancelNote() {
    setEditingNoteId(null)
    setNoteDraft('')
    setNoteError('')
  }

  async function saveNote(item: RepairOrder) {
    const note = noteDraft.trim()
    if (note.length > NOTE_LIMIT) {
      setNoteError('备注不能超过 ' + NOTE_LIMIT + ' 字')
      return
    }
    setBusyFor(item.id, 'note')
    setNoteError('')
    try {
      const token = await getAdminToken()
      const order = await updateRepairOrder({ id: item.id, status: item.status, staffNote: note }, token)
      applyOrder(order && order.id !== undefined ? order : { id: item.id, staffNote: note })
      setEditingNoteId(null)
      setNoteDraft('')
      setNoticeText('备注已保存')
    } catch (e) {
      const err = e as { status?: number; message?: string }
      if (err && err.status === 401) {
        cancelNote()
        reportAuthExpired()
      } else {
        setNoteError(err?.message || '保存备注失败')
      }
    } finally {
      clearBusyFor(item.id)
    }
  }

  async function remove(item: RepairOrder) {
    const label = item.name ? item.name + '（' + (item.studentNumber || '无学号') + '）' : 'ID ' + item.id
    if (!window.confirm('确认删除报修单「' + label + '」吗？删除后不可恢复。')) return
    setBusyFor(item.id, 'delete')
    try {
      const token = await getAdminToken()
      await deleteRepairOrder(item.id, token)
      const remaining = items.filter(entry => String(entry.id) !== String(item.id))
      setItems(remaining)
      setTotal(t => Math.max(0, t - 1))
      setSelectedIds(prev => prev.filter(id => id !== Number(item.id)))
      if (isEditingNote(item)) cancelNote()
      if (remaining.length === 0 && offset > 0) {
        const nextOffset = Math.max(0, offset - PAGE_SIZE)
        setOffset(nextOffset)
        void load(nextOffset)
      } else if (total > offset + remaining.length) {
        void load()
      }
      setNoticeText('已删除该报修单')
    } catch (e) {
      reportError(e, '删除失败')
    } finally {
      clearBusyFor(item.id)
    }
  }

  const busyText = (item: RepairOrder) => busy[String(item.id)] || ''

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-[var(--color-ink)]">报修单管理</h1>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)]">服务部处理记录，按学号、状态与提交日期筛选</p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full bg-[var(--color-surface-alt)] p-1" role="group" aria-label="状态筛选">
          {STATUS_OPTIONS.map(option => (
            <button
              key={option.value}
              type="button"
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                status === option.value ? 'bg-[var(--color-surface)] text-[var(--color-brand-dark)] shadow-[var(--shadow-soft)]' : 'text-[var(--color-ink-muted)]'
              }`}
              aria-pressed={status === option.value}
              disabled={loading}
              onClick={() => changeStatus(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <label className="relative min-w-56 flex-1 sm:max-w-xs">
          <span className="sr-only">搜索报修单</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            type="search"
            className="field pl-9"
            placeholder="搜索姓名 / 学号 / 问题描述"
            aria-label="搜索报修单"
            value={keywordInput}
            onChange={e => setKeywordInput(e.target.value)}
          />
        </label>

        <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => load()}>
          {loading ? '刷新中…' : '刷新'}
        </button>
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-3 text-sm" role="group" aria-label="日期范围筛选">
        <label>
          <span className="block text-xs text-[var(--color-ink-muted)]">开始日期</span>
          <input
            type="date"
            className="field"
            aria-label="开始日期"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={e => onDateChange(e.target.value, dateTo)}
          />
        </label>
        <span className="pb-2 text-[var(--color-ink-muted)]">至</span>
        <label>
          <span className="block text-xs text-[var(--color-ink-muted)]">结束日期</span>
          <input
            type="date"
            className="field"
            aria-label="结束日期"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={e => onDateChange(dateFrom, e.target.value)}
          />
        </label>
        <button type="button" className="btn btn-secondary" onClick={() => setQuickRange(14)}>近两周</button>
        <button type="button" className="btn btn-secondary" onClick={() => setQuickRange(30)}>近一个月</button>
        <button type="button" className="btn btn-secondary" disabled={!hasDateRange} onClick={clearDateRange}>清除</button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3 text-sm">
        <span className="text-[var(--color-ink-muted)]">已选 {selectedIds.length} 条</span>
        <button type="button" className="text-xs font-semibold text-[var(--color-brand-dark)] disabled:opacity-50" disabled={selectedIds.length === 0 || !batchIdle} onClick={() => setSelectedIds([])}>
          清空选择
        </button>
        <select
          className="field w-auto"
          aria-label="批量状态"
          value={batchStatus}
          disabled={!batchIdle}
          onChange={e => setBatchStatus(e.target.value)}
        >
          <option value="pending">待处理</option>
          <option value="processing">处理中</option>
          <option value="done">已完成</option>
        </select>
        <button type="button" className="btn btn-primary" disabled={!canBatch} onClick={applyBatchStatus}>
          {batchBusy === 'status' ? '应用中…' : '应用状态'}
        </button>
        <button type="button" className="btn btn-secondary text-[var(--color-danger)]" disabled={!canBatch} onClick={batchDelete}>
          {batchBusy === 'delete' ? '删除中…' : '批量删除'}
        </button>
        <button type="button" className="btn btn-secondary ml-auto" disabled={!batchIdle} onClick={exportCsv}>
          {batchBusy === 'export' ? '导出中…' : '导出表格'}
        </button>
      </div>

      {notice && <p role="status" className="mb-3 text-sm text-[var(--color-ok)]">{notice}</p>}
      {actionError && <p role="alert" className="mb-3 rounded-xl bg-[var(--color-danger-soft)] px-4 py-2 text-sm text-[var(--color-danger)]">{actionError}</p>}
      {filterError && <p role="alert" className="mb-3 rounded-xl bg-[var(--color-danger-soft)] px-4 py-2 text-sm text-[var(--color-danger)]">{filterError}</p>}

      {loading ? (
        <div className="flex items-center gap-3 py-8 text-sm text-[var(--color-ink-muted)]">
          <span className="spinner" aria-hidden="true" /> 正在加载…
        </div>
      ) : error ? (
        <div className="card flex items-center justify-between gap-4 p-5 text-sm">
          <span className="text-[var(--color-danger)]">{error}</span>
          <button type="button" className="btn btn-secondary" onClick={() => load()}>重试</button>
        </div>
      ) : items.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[var(--color-ink-muted)]">
          <p>{hasFilter ? '没有匹配结果' : '还没有报修单'}</p>
          <p className="mt-1">{hasFilter ? '试试其它关键词，或切换状态与日期筛选。' : '服务页收到新的报修提交后会出现在这里。'}</p>
        </div>
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--color-line)] text-xs text-[var(--color-ink-muted)]">
                <tr>
                  <th className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label="全选当前页"
                      checked={pageAllSelected}
                      ref={input => {
                        if (input) input.indeterminate = pageSomeSelected
                      }}
                      disabled={!batchIdle || items.length === 0}
                      onChange={e => {
                        const pageIds = items.map(item => Number(item.id))
                        if (e.target.checked) {
                          setSelectedIds(prev => Array.from(new Set([...prev, ...pageIds])))
                        } else {
                          setSelectedIds(prev => prev.filter(id => !pageIds.includes(id)))
                        }
                      }}
                    />
                  </th>
                  <th className="px-3 py-3 font-semibold">提交时间</th>
                  <th className="px-3 py-3 font-semibold">姓名 / 学号</th>
                  <th className="px-3 py-3 font-semibold">电脑型号</th>
                  <th className="px-3 py-3 font-semibold">问题描述</th>
                  <th className="px-3 py-3 font-semibold">联系方式</th>
                  <th className="px-3 py-3 font-semibold">状态</th>
                  <th className="px-3 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]">
                {items.map(item => {
                  const key = String(item.id)
                  const expandedRow = expanded[key]
                  const longDesc = String(item.description || '').length > DESC_LIMIT
                  const desc =
                    !item.description
                      ? '—'
                      : expandedRow || !longDesc
                        ? item.description
                        : item.description.slice(0, DESC_LIMIT) + '…'
                  return (
                    <tr key={key} className="align-top">
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label={`选择 ${item.name}`}
                          checked={selectedIds.includes(Number(item.id))}
                          disabled={!batchIdle}
                          onChange={e => {
                            const id = Number(item.id)
                            if (e.target.checked) setSelectedIds(prev => (prev.includes(id) ? prev : [...prev, id]))
                            else setSelectedIds(prev => prev.filter(entry => entry !== id))
                          }}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">{formatTime(item.createdAt)}</td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-[var(--color-ink)]">{item.name || '—'}</div>
                        <div className="text-xs text-[var(--color-ink-muted)]">{item.studentNumber || '—'}</div>
                      </td>
                      <td className="px-3 py-3">{item.computer || '—'}</td>
                      <td className="max-w-xs px-3 py-3">
                        <p className="whitespace-pre-wrap break-words">{desc}</p>
                        {longDesc && (
                          <button
                            type="button"
                            className="mt-1 text-xs font-semibold text-[var(--color-brand-dark)]"
                            onClick={() => setExpanded(prev => ({ ...prev, [key]: !prev[key] }))}
                          >
                            {expandedRow ? '收起' : '展开'}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        <div>{item.mobilephone || '—'}</div>
                        <div className="text-[var(--color-ink-muted)]">{item.qqNumber || '—'}</div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`tag ${STATUS_CLASS[item.status] || ''}`}>{STATUS_TEXT[item.status] || item.status || '未知'}</span>
                        <select
                          className="field mt-2 w-auto text-xs"
                          aria-label="修改状态"
                          value={item.status}
                          disabled={busyText(item) === 'status'}
                          onChange={e => onStatusChange(item, e.target.value)}
                        >
                          <option value="pending">待处理</option>
                          <option value="processing">处理中</option>
                          <option value="done">已完成</option>
                        </select>
                        <div className="mt-2 text-xs text-[var(--color-ink-muted)]">
                          {item.handledAt ? `完成于 ${formatTime(item.handledAt)}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right align-top">
                        {isEditingNote(item) ? (
                          <div className="w-56 text-left">
                            <label className="sr-only" htmlFor={`note-${key}`}>处理备注</label>
                            <textarea
                              id={`note-${key}`}
                              rows={3}
                              maxLength={NOTE_LIMIT}
                              className="field text-xs"
                              value={noteDraft}
                              onChange={e => setNoteDraft(e.target.value)}
                            />
                            {noteError && <p className="mt-1 text-xs text-[var(--color-danger)]">{noteError}</p>}
                            <div className="mt-1 flex gap-2 text-xs">
                              <button type="button" className="btn btn-primary px-3 py-1" disabled={busyText(item) === 'note'} onClick={() => saveNote(item)}>
                                {busyText(item) === 'note' ? '保存中…' : '保存'}
                              </button>
                              <button type="button" className="text-[var(--color-ink-muted)]" onClick={cancelNote}>取消</button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-end gap-1 text-xs">
                            <div className="text-[var(--color-ink-soft)]">{item.staffNote || '—'}</div>
                            <button type="button" className="font-semibold text-[var(--color-brand-dark)]" onClick={() => startNote(item)}>
                              {item.staffNote ? '改备注' : '添加备注'}
                            </button>
                            <button
                              type="button"
                              className="font-semibold text-[var(--color-danger)] disabled:opacity-50"
                              disabled={busyText(item) === 'delete'}
                              onClick={() => remove(item)}
                            >
                              {busyText(item) === 'delete' ? '删除中…' : '删除'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-ink-muted)]">
            <span>共 {total} 条 · 第 {page} / {pageCount} 页</span>
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary" disabled={page <= 1 || !batchIdle} onClick={() => goPage(page - 1)}>上一页</button>
              <button type="button" className="btn btn-secondary" disabled={page >= pageCount || !batchIdle} onClick={() => goPage(page + 1)}>下一页</button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
