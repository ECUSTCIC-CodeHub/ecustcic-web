<template>
  <div class="list-page">
    <div class="list-head">
      <div>
        <h3 class="list-title">报修单管理</h3>
        <p class="list-desc mb-0">服务部处理记录，按学号、状态与提交日期筛选</p>
      </div>
    </div>

    <div class="list-toolbar">
      <div class="status-filter" role="group" aria-label="状态筛选">
        <button
          v-for="opt in statusOptions"
          :key="opt.value"
          type="button"
          class="status-chip"
          :class="{ active: status === opt.value }"
          :aria-pressed="status === opt.value ? 'true' : 'false'"
          :disabled="loading"
          @click="changeStatus(opt.value)"
        >{{ opt.label }}</button>
      </div>
      <div class="search-box">
        <i class="fas fa-search"></i>
        <input
          v-model.trim="keywordInput"
          type="search"
          placeholder="搜索姓名 / 学号 / 问题描述"
          aria-label="搜索报修单"
        />
      </div>
      <button type="button" class="btn btn-cic-outline btn-sm refresh-btn" :disabled="loading" @click="refresh">
        <i class="fas fa-sync-alt mr-2"></i>{{ loading ? '刷新中…' : '刷新' }}
      </button>
    </div>

    <div class="date-toolbar" role="group" aria-label="日期范围筛选">
      <label class="date-field">
        <span class="date-label">开始日期</span>
        <input
          v-model="dateFrom"
          type="date"
          class="date-input"
          aria-label="开始日期"
          :max="dateTo || null"
          @change="onDateChange"
        />
      </label>
      <span class="date-sep">至</span>
      <label class="date-field">
        <span class="date-label">结束日期</span>
        <input
          v-model="dateTo"
          type="date"
          class="date-input"
          aria-label="结束日期"
          :min="dateFrom || null"
          @change="onDateChange"
        />
      </label>
      <div class="date-quick">
        <button type="button" class="btn btn-cic-outline btn-sm" @click="setQuickRange(14)">近两周</button>
        <button type="button" class="btn btn-cic-outline btn-sm" @click="setQuickRange(30)">近一个月</button>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          :disabled="!hasDateRange"
          @click="clearDateRange"
        >清除</button>
      </div>
    </div>

    <div class="batch-bar">
      <div class="batch-summary">
        <span class="batch-count">已选 {{ selectedCount }} 条</span>
        <button
          type="button"
          class="link-btn"
          :disabled="selectedCount === 0 || !batchIdle"
          @click="clearSelection"
        >清空选择</button>
      </div>
      <div class="batch-actions">
        <select
          v-model="batchStatus"
          class="status-select"
          aria-label="批量状态"
          :disabled="!batchIdle"
        >
          <option value="pending">待处理</option>
          <option value="processing">处理中</option>
          <option value="done">已完成</option>
        </select>
        <button type="button" class="btn btn-sm btn-cic" :disabled="!canBatch" @click="applyBatchStatus">
          {{ batchBusy === 'status' ? '应用中…' : '应用状态' }}
        </button>
        <button type="button" class="btn btn-sm btn-outline-danger" :disabled="!canBatch" @click="batchDelete">
          {{ batchBusy === 'delete' ? '删除中…' : '批量删除' }}
        </button>
      </div>
      <button type="button" class="btn btn-cic-outline btn-sm export-btn" :disabled="!batchIdle" @click="exportCsv">
        <i class="fas fa-file-csv mr-2"></i>{{ batchBusy === 'export' ? '导出中…' : '导出表格' }}
      </button>
    </div>

    <p v-if="notice" class="list-notice" role="status">
      <i class="fas fa-check-circle"></i>{{ notice }}
    </p>

    <div v-if="actionError" class="alert alert-danger list-alert" role="alert">
      <i class="fas fa-exclamation-triangle mr-2"></i>{{ actionError }}
    </div>

    <div v-if="filterError" class="alert alert-danger list-alert" role="alert">
      <i class="fas fa-exclamation-triangle mr-2"></i>{{ filterError }}
    </div>

    <div v-if="loading" class="text-center py-5">
      <div class="spinner-border text-primary"></div>
      <p class="text-muted mt-3 mb-0">正在加载…</p>
    </div>

    <div v-else-if="error" class="alert alert-danger">
      <i class="fas fa-exclamation-triangle mr-2"></i>{{ error }}
      <button class="btn btn-sm btn-outline-danger ml-3" @click="load">重试</button>
    </div>

    <div v-else-if="items.length === 0" class="empty cic-card">
      <i class="far fa-folder-open"></i>
      <h5>{{ hasFilter ? '没有匹配结果' : '还没有报修单' }}</h5>
      <p class="text-muted mb-0">
        {{ hasFilter ? '试试其它关键词，或切换状态与日期筛选。' : '服务页收到新的报修提交后会出现在这里。' }}
      </p>
    </div>

    <div v-else class="cic-card table-wrap">
      <table class="table align-middle mb-0">
        <thead>
          <tr>
            <th class="col-select">
              <input
                type="checkbox"
                class="row-check"
                aria-label="全选当前页"
                :checked="pageAllSelected"
                :indeterminate="pageSomeSelected"
                :disabled="!batchIdle || items.length === 0"
                @change="togglePageSelection($event)"
              />
            </th>
            <th class="col-time">提交时间</th>
            <th class="col-student">姓名 / 学号</th>
            <th class="col-computer">电脑型号</th>
            <th class="col-desc">问题描述</th>
            <th class="col-contact">联系方式</th>
            <th class="col-status">状态</th>
            <th class="col-actions text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="item in items" :key="item.id">
            <tr :class="{ 'row-busy': isBusy(item) }">
              <td class="col-select">
                <input
                  type="checkbox"
                  class="row-check"
                  :aria-label="'选择报修单 ' + (item.name || item.id)"
                  :checked="isSelected(item)"
                  :disabled="!batchIdle"
                  @change="toggleSelected(item, $event)"
                />
              </td>
              <td class="nowrap">{{ formatTime(item.createdAt) }}</td>
              <td class="nowrap">
                <div class="student-name">{{ item.name || '—' }}</div>
                <div class="student-no">{{ item.studentNumber || '—' }}</div>
              </td>
              <td>{{ item.computer || '—' }}</td>
              <td class="col-desc">
                <p class="desc-text mb-0">{{ descText(item) }}</p>
                <button v-if="isLongDesc(item)" type="button" class="link-btn" @click="toggleDesc(item)">
                  {{ isExpanded(item) ? '收起' : '展开全文' }}
                </button>
                <p v-if="item.staffNote" class="note-preview mb-0">备注：{{ item.staffNote }}</p>
              </td>
              <td class="nowrap">
                <div>{{ item.mobilephone || '—' }}</div>
                <div class="contact-qq">QQ：{{ item.qqNumber || '—' }}</div>
              </td>
              <td>
                <span class="tag" :class="statusClass(item.status)">{{ statusLabel(item.status) }}</span>
              </td>
              <td class="col-actions">
                <div class="row-actions">
                  <select
                    class="status-select"
                    :value="item.status"
                    :disabled="isBusy(item)"
                    aria-label="切换状态"
                    @change="onStatusChange(item, $event)"
                  >
                    <option value="pending">待处理</option>
                    <option value="processing">处理中</option>
                    <option value="done">已完成</option>
                  </select>
                  <button
                    type="button"
                    class="btn btn-sm btn-outline-primary"
                    :disabled="isBusy(item)"
                    @click="startNote(item)"
                  >{{ isEditingNote(item) ? '编辑中…' : '备注' }}</button>
                  <button
                    type="button"
                    class="btn btn-sm btn-outline-danger"
                    :disabled="isBusy(item)"
                    @click="remove(item)"
                  >{{ busyAction(item) === 'delete' ? '删除中…' : '删除' }}</button>
                </div>
              </td>
            </tr>
            <tr v-if="isEditingNote(item)" class="note-row">
              <td colspan="8">
                <div class="note-editor">
                  <textarea
                    v-model="noteDraft"
                    class="form-control note-input"
                    rows="3"
                    maxlength="500"
                    placeholder="记录处理过程、更换配件、取机时间等"
                    aria-label="处理备注"
                    :disabled="isBusy(item)"
                  ></textarea>
                  <div class="note-foot">
                    <span class="note-count">{{ noteDraft.length }} / 500</span>
                    <span v-if="noteError" class="note-error">{{ noteError }}</span>
                    <button
                      type="button"
                      class="btn btn-sm btn-cic"
                      :disabled="isBusy(item)"
                      @click="saveNote(item)"
                    >{{ busyAction(item) === 'note' ? '保存中…' : '保存备注' }}</button>
                    <button
                      type="button"
                      class="btn btn-sm btn-outline-secondary"
                      :disabled="isBusy(item)"
                      @click="cancelNote"
                    >取消</button>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <div v-if="!loading && !error && total > 0" class="pager">
      <span class="pager-info">共 {{ total }} 条 · 每页 {{ pageSize }} 条</span>
      <div class="pager-actions">
        <button
          type="button"
          class="btn btn-cic-outline btn-sm"
          aria-label="上一页"
          :disabled="page <= 1"
          @click="goPage(page - 1)"
        >上一页</button>
        <span class="pager-current">第 {{ page }} / {{ pageCount }} 页</span>
        <button
          type="button"
          class="btn btn-cic-outline btn-sm"
          aria-label="下一页"
          :disabled="page >= pageCount"
          @click="goPage(page + 1)"
        >下一页</button>
      </div>
    </div>
  </div>
</template>

<script>
import {
  getRepairOrders,
  updateRepairOrder,
  deleteRepairOrder,
  batchUpdateRepairOrders,
  batchDeleteRepairOrders
} from '@/api/repair';
import { getAdminToken, clearAdminToken } from '@/api/adminAuth';

const STATUS_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待处理' },
  { value: 'processing', label: '处理中' },
  { value: 'done', label: '已完成' }
];

const STATUS_TEXT = {
  pending: '待处理',
  processing: '处理中',
  done: '已完成'
};

const STATUS_CLASS = {
  pending: 'tag-pending',
  processing: 'tag-processing',
  done: 'tag-done'
};

const DESC_LIMIT = 80;
const NOTE_LIMIT = 500;
const PAGE_SIZE = 50;
const NOTICE_DURATION = 5000;
const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_ROWS = 2000;
const CSV_HEADER = ['提交时间', '姓名', '学工号', '电脑型号', '问题描述', '手机号', 'QQ', '状态', '处理备注', '完成时间'];

function pad2(num) {
  return String(num).padStart(2, '0');
}

function dateString(date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  // 公开提交的字段可能以 = + - @ 开头，前置单引号避免 Excel 当公式执行
  if (/^[=+\-@\t\r]/.test(text) || /^\s+[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

function downloadCsv(content, filename) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default {
  name: 'RepairList',
  data() {
    return {
      items: [],
      total: 0,
      offset: 0,
      pageSize: PAGE_SIZE,
      loading: true,
      error: '',
      notice: '',
      actionError: '',
      filterError: '',
      status: 'all',
      statusOptions: STATUS_OPTIONS,
      keywordInput: '',
      keyword: '',
      dateFrom: '',
      dateTo: '',
      keywordTimer: null,
      noticeTimer: null,
      seq: 0,
      expanded: {},
      busy: {},
      selectedIds: [],
      batchStatus: 'pending',
      batchBusy: '',
      editingNoteId: null,
      noteDraft: '',
      noteError: ''
    };
  },
  computed: {
    hasDateRange() {
      return Boolean(this.dateFrom || this.dateTo);
    },
    hasFilter() {
      return this.status !== 'all' || this.keyword !== '' || this.hasDateRange;
    },
    pageCount() {
      return Math.max(1, Math.ceil(this.total / this.pageSize));
    },
    page() {
      return Math.min(this.pageCount, Math.floor(this.offset / this.pageSize) + 1);
    },
    maxOffset() {
      return Math.max(0, (this.pageCount - 1) * this.pageSize);
    },
    selectedCount() {
      return this.selectedIds.length;
    },
    batchIdle() {
      return this.batchBusy === '';
    },
    canBatch() {
      return this.selectedIds.length > 0 && this.batchIdle;
    },
    pageAllSelected() {
      return this.items.length > 0 && this.items.every(item => this.isSelected(item));
    },
    pageSomeSelected() {
      return !this.pageAllSelected && this.items.some(item => this.isSelected(item));
    }
  },
  watch: {
    keywordInput(value) {
      if (this.keywordTimer) clearTimeout(this.keywordTimer);
      this.keywordTimer = setTimeout(() => {
        this.keywordTimer = null;
        if (this.keyword === value) return;
        this.keyword = value;
        this.selectedIds = [];
        this.offset = 0;
        this.load();
      }, 300);
    }
  },
  created() {
    this.load();
  },
  beforeUnmount() {
    if (this.keywordTimer) clearTimeout(this.keywordTimer);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
  },
  methods: {
    async load() {
      const seq = ++this.seq;
      this.loading = true;
      this.error = '';
      this.actionError = '';
      this.filterError = '';
      this.clearNotice();
      try {
        const token = await getAdminToken();
        const data = await getRepairOrders({
          status: this.status,
          keyword: this.keyword,
          from: this.dateFrom,
          to: this.dateTo,
          limit: this.pageSize,
          offset: this.offset,
          token
        });
        if (seq !== this.seq) return;
        const orders = data && Array.isArray(data.orders) ? data.orders : [];
        const total = data && data.total !== undefined && data.total !== null ? Number(data.total) : orders.length;
        this.items = orders;
        this.total = Number.isFinite(total) && total >= 0 ? total : orders.length;
        if (this.offset > this.maxOffset) {
          this.offset = this.maxOffset;
          this.load();
          return;
        }
        this.resetRowState();
      } catch (e) {
        if (seq !== this.seq) return;
        if (e && e.status === 401) {
          clearAdminToken();
          this.error = '登录状态已过期，请重新登录';
        } else if (e && e.status === 400) {
          this.filterError = (e && e.message) || '筛选条件有误';
        } else {
          this.error = (e && e.message) || '加载失败';
        }
      } finally {
        if (seq === this.seq) this.loading = false;
      }
    },
    resetRowState() {
      this.expanded = {};
      if (this.editingNoteId === null) return;
      const exists = this.items.some(item => String(item.id) === String(this.editingNoteId));
      if (!exists) this.cancelNote();
    },
    refresh() {
      this.load();
    },
    goPage(target) {
      const next = Math.min(Math.max(1, target), this.pageCount);
      const offset = (next - 1) * this.pageSize;
      if (offset === this.offset) return;
      this.offset = offset;
      this.load();
    },
    changeStatus(value) {
      if (this.status === value) return;
      this.status = value;
      this.selectedIds = [];
      this.offset = 0;
      this.load();
    },
    onDateChange() {
      this.filterError = '';
      if (this.dateFrom && this.dateTo && this.dateFrom > this.dateTo) {
        this.filterError = '起始日期不能晚于结束日期';
        return;
      }
      this.selectedIds = [];
      this.offset = 0;
      this.load();
    },
    setQuickRange(days) {
      const today = new Date();
      this.dateFrom = dateString(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1)));
      this.dateTo = dateString(today);
      this.onDateChange();
    },
    clearDateRange() {
      if (!this.hasDateRange) return;
      this.dateFrom = '';
      this.dateTo = '';
      this.onDateChange();
    },
    statusLabel(value) {
      return STATUS_TEXT[value] || value || '未知';
    },
    statusClass(value) {
      return STATUS_CLASS[value] || 'tag-unknown';
    },
    isSelected(item) {
      return this.selectedIds.includes(Number(item.id));
    },
    toggleSelected(item, event) {
      const id = Number(item.id);
      if (event.target.checked) {
        if (!this.selectedIds.includes(id)) this.selectedIds = [...this.selectedIds, id];
        return;
      }
      this.selectedIds = this.selectedIds.filter(entry => entry !== id);
    },
    togglePageSelection(event) {
      const pageIds = this.items.map(item => Number(item.id));
      if (event.target.checked) {
        const merged = this.selectedIds.slice();
        pageIds.forEach(id => {
          if (!merged.includes(id)) merged.push(id);
        });
        this.selectedIds = merged;
        return;
      }
      this.selectedIds = this.selectedIds.filter(id => !pageIds.includes(id));
    },
    clearSelection() {
      this.selectedIds = [];
    },
    isExpanded(item) {
      return Boolean(this.expanded[item.id]);
    },
    toggleDesc(item) {
      this.expanded = { ...this.expanded, [item.id]: !this.expanded[item.id] };
    },
    isLongDesc(item) {
      return String(item.description || '').length > DESC_LIMIT;
    },
    descText(item) {
      const text = String(item.description || '');
      if (!text) return '—';
      if (this.isExpanded(item) || text.length <= DESC_LIMIT) return text;
      return text.slice(0, DESC_LIMIT) + '…';
    },
    formatTime(value) {
      if (value === null || value === undefined || value === '') return '—';
      let date;
      if (typeof value === 'number') {
        date = new Date(value < 1e12 ? value * 1000 : value);
      } else {
        const text = String(value).trim();
        if (/^\d+$/.test(text)) {
          const num = Number(text);
          date = new Date(num < 1e12 ? num * 1000 : num);
        } else {
          date = new Date(text);
        }
      }
      if (Number.isNaN(date.getTime())) return String(value);
      return (
        date.getFullYear() +
        '-' + pad2(date.getMonth() + 1) +
        '-' + pad2(date.getDate()) +
        ' ' + pad2(date.getHours()) +
        ':' + pad2(date.getMinutes())
      );
    },
    isBusy(item) {
      return Boolean(this.busy[item.id]);
    },
    busyAction(item) {
      return this.busy[item.id] || '';
    },
    setBusy(id, action) {
      this.busy = { ...this.busy, [id]: action };
    },
    clearBusy(id) {
      const next = { ...this.busy };
      delete next[id];
      this.busy = next;
    },
    applyOrder(order) {
      if (!order || order.id === undefined || order.id === null) return;
      const index = this.items.findIndex(item => String(item.id) === String(order.id));
      if (index < 0) return;
      this.items.splice(index, 1, { ...this.items[index], ...order });
    },
    clearNotice() {
      if (this.noticeTimer) {
        clearTimeout(this.noticeTimer);
        this.noticeTimer = null;
      }
      this.notice = '';
    },
    setNotice(text) {
      this.clearNotice();
      this.actionError = '';
      this.notice = text;
      this.noticeTimer = setTimeout(() => {
        this.noticeTimer = null;
        this.notice = '';
      }, NOTICE_DURATION);
    },
    reportAuthExpired() {
      clearAdminToken();
      this.error = '登录状态已过期，请重新登录';
    },
    reportError(e, fallback) {
      if (e && e.status === 401) {
        this.reportAuthExpired();
        return;
      }
      const message = (e && e.message) || '未知错误';
      this.clearNotice();
      this.actionError = fallback + '：' + message;
    },
    async onStatusChange(item, event) {
      const next = event.target.value;
      if (!next || next === item.status) return;
      this.setBusy(item.id, 'status');
      try {
        const token = await getAdminToken();
        const order = await updateRepairOrder({ id: item.id, status: next }, token);
        this.applyOrder(order && order.id !== undefined && order.id !== null
          ? order
          : { id: item.id, status: next });
        this.setNotice('状态已更新');
      } catch (e) {
        event.target.value = item.status || '';
        this.reportError(e, '更新状态失败');
      } finally {
        this.clearBusy(item.id);
      }
    },
    async applyBatchStatus() {
      if (!this.canBatch) return;
      const ids = this.selectedIds.slice();
      this.batchBusy = 'status';
      try {
        const token = await getAdminToken();
        const result = await batchUpdateRepairOrders({ ids, status: this.batchStatus }, token);
        const updated = result && result.updated !== undefined && result.updated !== null
          ? Number(result.updated)
          : ids.length;
        const missing = result && Array.isArray(result.missing) ? result.missing.map(Number) : [];
        if (missing.length) {
          this.selectedIds = this.selectedIds.filter(id => !missing.includes(id));
        }
        await this.load();
        this.setNotice(
          '已更新 ' + updated + ' 条' + (missing.length ? '，' + missing.length + ' 条已不存在' : '')
        );
      } catch (e) {
        this.reportError(e, '批量更新失败');
      } finally {
        this.batchBusy = '';
      }
    },
    async batchDelete() {
      if (!this.canBatch) return;
      const ids = this.selectedIds.slice();
      if (!confirm('确认删除选中的 ' + ids.length + ' 条报修单吗？删除后不可恢复。')) return;
      this.batchBusy = 'delete';
      try {
        const token = await getAdminToken();
        const result = await batchDeleteRepairOrders(ids, token);
        const deleted = result && result.deleted !== undefined && result.deleted !== null
          ? Number(result.deleted)
          : ids.length;
        const missing = result && Array.isArray(result.missing) ? result.missing.map(Number) : [];
        this.selectedIds = this.selectedIds.filter(id => !ids.includes(id));
        this.cancelNote();
        await this.load();
        this.setNotice(
          '已删除 ' + deleted + ' 条' + (missing.length ? '，' + missing.length + ' 条已不存在' : '')
        );
      } catch (e) {
        this.reportError(e, '批量删除失败');
      } finally {
        this.batchBusy = '';
      }
    },
    async collectForExport(token) {
      const wanted = new Set(this.selectedIds.map(Number));
      const collected = [];
      const found = new Set();
      let scanned = 0;
      let total = Infinity;
      while (scanned < total && scanned < EXPORT_MAX_ROWS) {
        const data = await getRepairOrders({
          status: this.status,
          keyword: this.keyword,
          from: this.dateFrom,
          to: this.dateTo,
          limit: EXPORT_PAGE_SIZE,
          offset: scanned,
          token
        });
        const page = data && Array.isArray(data.orders) ? data.orders : [];
        const nextTotal = data && data.total !== undefined && data.total !== null
          ? Number(data.total)
          : scanned + page.length;
        if (Number.isFinite(nextTotal) && nextTotal >= 0) total = nextTotal;
        if (page.length === 0) break;
        if (wanted.size) {
          page.forEach(item => {
            const id = Number(item.id);
            if (!wanted.has(id) || found.has(id)) return;
            found.add(id);
            collected.push(item);
          });
          if (found.size === wanted.size) break;
        } else {
          if (total > EXPORT_MAX_ROWS) throw new Error('数据过多，请缩小筛选范围');
          collected.push(...page);
        }
        scanned += page.length;
      }
      if (!wanted.size && total > EXPORT_MAX_ROWS) throw new Error('数据过多，请缩小筛选范围');
      return { rows: collected, missing: Math.max(0, wanted.size - found.size) };
    },
    buildCsv(orders) {
      const lines = [CSV_HEADER.map(csvCell).join(',')];
      orders.forEach(item => {
        lines.push([
          this.formatTime(item.createdAt),
          item.name || '',
          item.studentNumber || '',
          item.computer || '',
          item.description || '',
          item.mobilephone || '',
          item.qqNumber || '',
          this.statusLabel(item.status),
          item.staffNote || '',
          this.formatTime(item.handledAt)
        ].map(csvCell).join(','));
      });
      return '\uFEFF' + lines.join('\r\n');
    },
    async exportCsv() {
      if (!this.batchIdle) return;
      this.batchBusy = 'export';
      this.clearNotice();
      this.actionError = '';
      try {
        const token = await getAdminToken();
        const { rows, missing } = await this.collectForExport(token);
        if (rows.length === 0) {
          this.actionError = '没有可导出的数据';
          return;
        }
        downloadCsv(this.buildCsv(rows), '报修单-' + dateString(new Date()) + '.csv');
        this.setNotice('已导出 ' + rows.length + ' 条' + (missing ? '，另有 ' + missing + ' 条选中项不在导出范围' : ''));
      } catch (e) {
        if (e && e.status === 401) {
          this.reportAuthExpired();
        } else {
          this.clearNotice();
          this.actionError = (e && e.message) || '导出失败';
        }
      } finally {
        this.batchBusy = '';
      }
    },
    isEditingNote(item) {
      return this.editingNoteId !== null && String(this.editingNoteId) === String(item.id);
    },
    startNote(item) {
      if (this.isEditingNote(item)) return;
      this.editingNoteId = item.id;
      this.noteDraft = item.staffNote || '';
      this.noteError = '';
    },
    cancelNote() {
      this.editingNoteId = null;
      this.noteDraft = '';
      this.noteError = '';
    },
    async saveNote(item) {
      const note = this.noteDraft.trim();
      if (note.length > NOTE_LIMIT) {
        this.noteError = '备注不能超过 ' + NOTE_LIMIT + ' 字';
        return;
      }
      this.setBusy(item.id, 'note');
      this.noteError = '';
      try {
        const token = await getAdminToken();
        const order = await updateRepairOrder(
          { id: item.id, status: item.status, staffNote: note },
          token
        );
        this.applyOrder(order && order.id !== undefined && order.id !== null
          ? order
          : { id: item.id, staffNote: note });
        this.editingNoteId = null;
        this.noteDraft = '';
        this.setNotice('备注已保存');
      } catch (e) {
        if (e && e.status === 401) {
          this.cancelNote();
          this.reportAuthExpired();
        } else {
          this.noteError = (e && e.message) || '保存备注失败';
        }
      } finally {
        this.clearBusy(item.id);
      }
    },
    async remove(item) {
      const label = item.name
        ? item.name + '（' + (item.studentNumber || '无学号') + '）'
        : 'ID ' + item.id;
      if (!confirm('确认删除报修单「' + label + '」吗？删除后不可恢复。')) return;
      this.setBusy(item.id, 'delete');
      try {
        const token = await getAdminToken();
        await deleteRepairOrder(item.id, token);
        this.items = this.items.filter(entry => String(entry.id) !== String(item.id));
        this.total = Math.max(0, this.total - 1);
        this.selectedIds = this.selectedIds.filter(id => id !== Number(item.id));
        if (this.isEditingNote(item)) this.cancelNote();
        if (this.items.length === 0 && this.offset > 0) {
          this.offset = Math.max(0, this.offset - this.pageSize);
          this.load();
        } else if (this.total > this.offset + this.items.length) {
          // 删除后本页缺一个位置，后面还有数据时补拉，避免 "49 行 / 每页 50 条" 的空缺
          this.load();
        }
        this.setNotice('已删除该报修单');
      } catch (e) {
        this.reportError(e, '删除失败');
      } finally {
        this.clearBusy(item.id);
      }
    }
  }
};
</script>

<style scoped>
.list-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
  text-align: left;
}

.list-title {
  font-size: 1.5rem;
  font-weight: 700;
  margin-bottom: 0.25rem;
  color: var(--ink, #1f2937);
  text-align: left;
}

.list-desc {
  font-size: 0.88rem;
  color: var(--ink-muted, #6b7280);
  text-align: left;
}

.list-toolbar {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}

.status-filter {
  display: inline-flex;
  background: #eef2f7;
  border-radius: 999px;
  padding: 0.2rem;
}

.status-chip {
  border: none;
  background: transparent;
  padding: 0.35rem 0.9rem;
  border-radius: 999px;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--ink-muted, #6b7280);
  transition: all 0.2s ease;
}

.status-chip:hover:not(:disabled) {
  color: var(--accent-dark, #2980b9);
}

.status-chip.active {
  background: #fff;
  color: var(--accent-dark, #2980b9);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12);
}

.status-chip:disabled {
  opacity: 0.6;
}

.search-box {
  flex: 1;
  min-width: 220px;
  max-width: 340px;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #fff;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 999px;
  padding: 0.35rem 0.9rem;
}

.search-box i {
  color: #9ca3af;
  font-size: 0.85rem;
}

.search-box input {
  border: none;
  outline: none;
  flex: 1;
  min-width: 0;
  font-size: 0.9rem;
  background: transparent;
}

.refresh-btn {
  white-space: nowrap;
}

.date-toolbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}

.date-field {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 0;
  max-width: 100%;
}

.date-label {
  font-size: 0.82rem;
  color: var(--ink-muted, #6b7280);
  white-space: nowrap;
}

.date-input {
  font-size: 0.85rem;
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 6px;
  background: #fff;
  color: var(--ink, #1f2937);
  max-width: 100%;
}

.date-sep {
  font-size: 0.82rem;
  color: var(--ink-muted, #6b7280);
}

.date-quick {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.batch-bar {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
  padding: 0.5rem 0.85rem;
  background: #fff;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 10px;
}

.batch-summary {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.85rem;
  color: var(--ink-muted, #6b7280);
}

.batch-count {
  font-weight: 600;
  color: var(--ink, #1f2937);
  white-space: nowrap;
}

.batch-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.export-btn {
  margin-left: auto;
  white-space: nowrap;
}

.list-notice {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0 0 1rem;
  padding: 0.5rem 0.9rem;
  border-radius: 8px;
  background: rgba(25, 135, 84, 0.1);
  color: #198754;
  font-size: 0.85rem;
}

.list-alert {
  padding: 0.5rem 0.9rem;
  font-size: 0.88rem;
}

.table-wrap {
  overflow-x: auto;
  padding: 0.25rem 0.5rem;
}

.table {
  font-size: 0.9rem;
}

.table thead th {
  border-top: none;
  border-bottom: 1px solid var(--line, #e5e7eb);
  color: var(--ink-muted, #6b7280);
  font-weight: 600;
  font-size: 0.82rem;
  white-space: nowrap;
}

.col-select {
  width: 2.5rem;
}

.row-check {
  width: 1rem;
  height: 1rem;
  cursor: pointer;
  vertical-align: middle;
}

.row-check:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.col-desc {
  min-width: 240px;
  max-width: 360px;
}

.col-actions {
  min-width: 220px;
}

.nowrap {
  white-space: nowrap;
}

.student-name {
  font-weight: 600;
  color: var(--ink, #1f2937);
}

.student-no {
  font-size: 0.8rem;
  color: var(--ink-muted, #6b7280);
}

.desc-text {
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--ink-soft, #4b5563);
}

.link-btn {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 0.78rem;
  color: var(--accent-dark, #2980b9);
}

.link-btn:hover:not(:disabled) {
  text-decoration: underline;
}

.link-btn:disabled {
  color: #9ca3af;
  cursor: not-allowed;
  text-decoration: none;
}

.note-preview {
  margin-top: 0.3rem;
  font-size: 0.78rem;
  color: var(--ink-muted, #6b7280);
  white-space: pre-wrap;
  word-break: break-word;
}

.contact-qq {
  font-size: 0.8rem;
  color: var(--ink-muted, #6b7280);
}

.tag {
  display: inline-block;
  font-size: 0.75rem;
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  white-space: nowrap;
}

.tag-pending {
  background: rgba(255, 193, 7, 0.16);
  color: #a16207;
}

.tag-processing {
  background: rgba(52, 152, 219, 0.12);
  color: var(--accent-dark, #2980b9);
}

.tag-done {
  background: rgba(25, 135, 84, 0.1);
  color: #198754;
}

.tag-unknown {
  background: #eef2f7;
  color: #6b7280;
}

.row-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.status-select {
  font-size: 0.82rem;
  padding: 0.25rem 0.5rem;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 6px;
  background: #fff;
  color: var(--ink, #1f2937);
}

.status-select:disabled {
  opacity: 0.6;
}

.row-busy .row-actions {
  opacity: 0.75;
}

.note-row td {
  background: var(--surface-alt, #f8fafc);
  border-top: none;
}

.note-editor {
  padding: 0.25rem 0.25rem 0.5rem;
}

.note-input {
  font-size: 0.88rem;
}

.note-foot {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-top: 0.5rem;
  flex-wrap: wrap;
}

.note-count {
  font-size: 0.78rem;
  color: var(--ink-muted, #6b7280);
}

.note-error {
  font-size: 0.78rem;
  color: #dc3545;
}

.note-foot .btn-cic {
  margin-left: auto;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  margin-top: 0.85rem;
  font-size: 0.85rem;
  color: var(--ink-muted, #6b7280);
}

.pager-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.pager-current {
  color: var(--ink, #1f2937);
  font-weight: 600;
  white-space: nowrap;
}

.empty {
  text-align: center;
  padding: 3rem 1.5rem;
}

.empty i {
  font-size: 2rem;
  color: #9ca3af;
  margin-bottom: 0.8rem;
}

.empty h5 {
  font-weight: 700;
}
</style>
