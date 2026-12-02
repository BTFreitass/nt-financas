/**
 * TransactionController — controller central de transações:
 * CRUD, separação Tipo/Categoria, ciclo de fatura de cartão, regras automáticas,
 * deduplicação de extratos, ações em lote, comprovantes, alertas de meta e IA.
 */
import { TransactionModel }   from '../models/TransactionModel.js';
import { SubscriptionModel }  from '../models/SubscriptionModel.js';
import { calcBillingMonth }   from '../models/CardModel.js';
import { matchCategorizationRule } from '../models/RuleModel.js';
import { AIService }          from '../services/AIService.js';
import { StatementParser }    from '../services/StatementParser.js';
import { flagDuplicates }     from '../services/DeduplicationService.js';
import { ReceiptService }     from '../services/ReceiptService.js';
import { DashboardView }      from '../views/DashboardView.js';
import { ModalView }          from '../views/ModalView.js';
import { UserModel }          from '../models/UserModel.js';
import { ReportService }      from '../services/ReportService.js';
import { DateUtils }          from '../utils/DateUtils.js';
import { esc, isIncome, isExpense, getTxType } from '../utils/sanitize.js';
import { state }              from '../state.js';
import {
    currentMonthKey,
    DEFAULT_EXPENSE_CATEGORIES,
    DEFAULT_INCOME_CATEGORIES,
    DEFAULT_METHODS
} from '../config.js';

export class TransactionController {
    constructor({ getSelectedMonth, onTransactionsUpdated } = {}) {
        this.getSelectedMonth      = getSelectedMonth;
        this.onTransactionsUpdated = onTransactionsUpdated;
        this._selectedIds          = new Set();
    }

    init() {
        this._currentSort = 'newest';
        this._currentType = 'all';
        this._searchQuery = '';
        this._page        = 1;
        this._pageSize    = 20;

        this._bindManualForm();
        this._bindImportModal();
        this._bindSummaryActions();
        this._bindEditModal();
        this._bindCategoriesManager();
        this._bindSortButtons();
        this._bindFilterPanel();
        this._bindSearchBar();
        this._bindPdfReport();
        this._bindAutocomplete();
        this._bindPagination();
        this._bindBulkActions();
        this.refreshCategorySelectors();
        this.refreshMethodSelectors();

        const dateEl = document.getElementById('transaction-date');
        if (dateEl) dateEl.value = DateUtils.today();
    }

    refreshMethodSelectors() {
        const base  = [...DEFAULT_METHODS, ...state.customMethods];
        const order = state.customMethodsOrder || [];
        const allMethods = [...base].sort((a, b) => {
            const ia = order.indexOf(a), ib = order.indexOf(b);
            if (ia === -1 && ib === -1) return base.indexOf(a) - base.indexOf(b);
            if (ia === -1) return 1;
            if (ib === -1) return -1;
            return ia - ib;
        });

        ['method', 'edit-method'].forEach(id => {
            const sel = document.getElementById(id);
            if (!sel) return;
            const current = sel.value;
            sel.innerHTML = allMethods.map(m =>
                `<option value="${esc(m)}"${m === current ? ' selected' : ''}>${esc(m)}</option>`
            ).join('');
            if (current && allMethods.includes(current)) sel.value = current;
        });
    }

    refreshCategorySelectors(forceType = null) {
        const typeVal = forceType || document.getElementById('tx-type')?.value || 'expense';
        const catsFor = (tp) => tp === 'income'
            ? [...DEFAULT_INCOME_CATEGORIES, ...state.customCategories]
            : tp === 'transfer'
                ? ['Transferência']
                : [...DEFAULT_EXPENSE_CATEGORIES, ...state.customCategories];

        const fill = (id, tp) => {
            const sel = document.getElementById(id);
            if (!sel) return;
            const list    = catsFor(tp);
            const current = sel.value;
            sel.innerHTML = list.map(c =>
                `<option value="${esc(c)}"${c === current ? ' selected' : ''}>${esc(c)}</option>`
            ).join('');
            if (current && list.includes(current)) sel.value = current;
        };

        fill('category', typeVal);
        const editType = document.getElementById('edit-tx-type')?.value || 'expense';
        fill('edit-category', editType);
        this._renderCategoriesManager();
    }

    _activeSpaceId() {
        return (state.viewMode === 'shared' && state.sharedSpaceId) ? state.sharedSpaceId : null;
    }

    startSync({ onFirstLoad } = {}) {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        if (state.unsubscribeTrans) state.unsubscribeTrans();

        let firstSnapshot = true;
        state.unsubscribeTrans = TransactionModel.subscribe(
            uid,
            (data) => {
                state.transactions = data;
                this.refreshDashboard();
                if (this.onTransactionsUpdated) this.onTransactionsUpdated();
                if (firstSnapshot && onFirstLoad) {
                    firstSnapshot = false;
                    onFirstLoad();
                }
            },
            this._activeSpaceId(),
            (err) => {
                ModalView.showToast('Erro ao carregar transações' + (err?.code ? ` (${err.code})` : '') + '.', 'error');
            }
        );
    }

    stopSync() {
        if (state.unsubscribeTrans) { state.unsubscribeTrans(); state.unsubscribeTrans = null; }
    }

    restartSync({ onFirstLoad } = {}) {
        this.stopSync();
        this.startSync({ onFirstLoad });
    }

    refreshDashboard() {
        const monthKey = this.getSelectedMonth();
        const filtered = state.transactions.filter(t => t.monthKey === monthKey);

        const income      = filtered.filter(isIncome).reduce((a, b) => a + b.amount, 0);
        const cardDebt    = filtered.filter(t => isExpense(t) && t.method === 'Cartão').reduce((a, b) => a + b.amount, 0);
        const instantExit = filtered.filter(t => isExpense(t) && (t.method !== 'Cartão' && (t.method !== 'Boleto' || t.paid))).reduce((a, b) => a + b.amount, 0);
        const pending     = filtered.filter(t => isExpense(t) && !t.paid).reduce((a, b) => a + b.amount, 0);

        DashboardView.updateCards({
            balance:      income - instantExit,
            income,
            cardDebt,
            pending,
            finalBalance: income - instantExit - pending
        });

        const q = (this._searchQuery || '').toLowerCase().trim();
        let displayed = filtered.filter(t => {
            if (this._currentType === 'income')  return isIncome(t);
            if (this._currentType === 'expense') return isExpense(t);
            if (this._currentType === 'pending') return !t.paid && isExpense(t);
            return true;
        });
        if (q) {
            displayed = displayed.filter(t =>
                (t.desc     || '').toLowerCase().includes(q) ||
                (t.category || '').toLowerCase().includes(q) ||
                (t.method   || '').toLowerCase().includes(q) ||
                (t.bank     || '').toLowerCase().includes(q) ||
                (t.place    || '').toLowerCase().includes(q)
            );
        }

        const sorted  = [...displayed];
        const sort    = this._currentSort || 'newest';
        const getDate = (t) => t.date || (t.createdAt ? t.createdAt.slice(0, 10) : null) || (t.monthKey ? t.monthKey + '-01' : '1970-01-01');
        if      (sort === 'oldest')  sorted.sort((a, b) => getDate(a).localeCompare(getDate(b)));
        else if (sort === 'highest') sorted.sort((a, b) => b.amount - a.amount);
        else if (sort === 'lowest')  sorted.sort((a, b) => a.amount - b.amount);
        else                         sorted.sort((a, b) => getDate(b).localeCompare(getDate(a)));

        const totalItems = sorted.length;
        const totalPages = Math.max(1, Math.ceil(totalItems / this._pageSize));
        if (this._page > totalPages) this._page = totalPages;
        const pageItems = sorted.slice((this._page - 1) * this._pageSize, this._page * this._pageSize);

        DashboardView.renderTransactionList(pageItems, {
            onTogglePaid:      (id) => this.togglePaid(id),
            onDelete:          (id) => this.confirmDelete(id),
            onEdit:            (id) => this.editTransaction(id),
            selectedIds:       this._selectedIds,
            onSelectionChange: (id, checked) => {
                if (checked) this._selectedIds.add(id);
                else this._selectedIds.delete(id);
                this._updateBulkBar();
            }
        }, 'presorted');

        this._renderPaginationBar(totalItems, totalPages);
        this._updateBulkBar();

        const monthFilter = document.getElementById('month-filter');
        if (monthFilter) {
            DashboardView.setMonthDisplay(monthFilter.options[monthFilter.selectedIndex]?.text || '');
            const monthOptions = Array.from(monthFilter.options).map(o => o.value);
            DashboardView.updateChart(state.chart, monthOptions, state.transactions, currentMonthKey);
        }

        DashboardView.updatePieChart(state.pieChart, filtered);
        DashboardView.renderBudgetBars(filtered, state.budgets);
        DashboardView.renderSharedSplit(filtered);
        this._renderRolledBalance(monthKey);
        this._refreshClientSelector();
    }

    _updateBulkBar() {
        const bar   = document.getElementById('bulk-actions-bar');
        const count = document.getElementById('bulk-selected-count');
        if (!bar) return;
        const n = this._selectedIds.size;
        bar.classList.toggle('hidden', n === 0);
        if (count) count.innerText = `${n} selecionado(s)`;
    }

    _bindBulkActions() {
        document.getElementById('btn-bulk-pay')?.addEventListener('click', async () => {
            const uid = state.currentUser?.uid;
            if (!uid || !this._selectedIds.size) return;
            await TransactionModel.bulkSetPaid(uid, [...this._selectedIds], true, this._activeSpaceId());
            this._selectedIds.clear();
            this._updateBulkBar();
            ModalView.showToast('Registos marcados como pagos!', 'success');
        });

        document.getElementById('btn-bulk-delete')?.addEventListener('click', () => {
            const uid = state.currentUser?.uid;
            const ids = [...this._selectedIds];
            if (!uid || !ids.length) return;
            ModalView.openConfirmModal({
                title:        'Eliminar Selecionados',
                message:      `Eliminar ${ids.length} transação(ões) selecionada(s)?`,
                confirmLabel: 'Sim, eliminar',
                onConfirm: async () => {
                    await TransactionModel.clearAll(uid, ids, this._activeSpaceId());
                    this._selectedIds.clear();
                    this._updateBulkBar();
                    ModalView.showToast(`${ids.length} registo(s) eliminado(s).`, 'success');
                }
            });
        });

        document.getElementById('btn-bulk-clear')?.addEventListener('click', () => {
            this._selectedIds.clear();
            this.refreshDashboard();
        });
    }

    _renderRolledBalance(monthKey) {
        const el = document.getElementById('rolled-balance-banner');
        if (!el) return;

        const prevKey   = DateUtils.addMonths(monthKey, -1);
        const prevTrans = state.transactions.filter(t => t.monthKey === prevKey);
        if (!prevTrans.length) { el.classList.add('hidden'); return; }

        const income   = prevTrans.filter(isIncome).reduce((s, t) => s + t.amount, 0);
        const expenses = prevTrans.filter(isExpense).reduce((s, t) => s + t.amount, 0);
        const balance  = income - expenses;
        if (Math.abs(balance) < 0.01) { el.classList.add('hidden'); return; }

        const fmtCur = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const label  = DateUtils.monthKeyToLabel(prevKey);

        el.classList.remove('hidden');
        el.innerHTML = `
            <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="flex items-center gap-2">
                    <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wide">Saldo ${esc(label)}</span>
                    <span class="font-bold text-sm money-value ${balance >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${fmtCur(balance)}</span>
                </div>
                ${balance > 0 ? `
                <button id="btn-inject-balance"
                    class="px-3 py-1.5 bg-emerald-600 text-white text-[10px] font-bold rounded-xl hover:bg-emerald-700 transition">
                    Usar como Saldo Inicial
                </button>` : ''}
            </div>`;

        document.getElementById('btn-inject-balance')?.addEventListener('click', async () => {
            if (!state.currentUser?.uid) return;
            const already = state.transactions.some(t => t.monthKey === monthKey && t.isRolledBalance);
            if (already) { ModalView.showToast('Saldo inicial já injectado neste mês.', 'error'); return; }

            await this.addTransaction({
                desc:            `Saldo Inicial (${label})`,
                amount:          balance,
                type:            'income',
                category:        'Outros',
                method:          'Dinheiro/Pix',
                dateKey:         monthKey,
                date:            `${monthKey}-01`,
                isRolledBalance: true
            });
            ModalView.showToast('Saldo inicial injectado!', 'success');
        });
    }

    _renderPaginationBar(totalItems, totalPages) {
        const bar = document.getElementById('pagination-bar');
        if (!bar) return;
        if (totalItems === 0) { bar.classList.add('hidden'); return; }
        bar.classList.remove('hidden');

        const info  = document.getElementById('pagination-info');
        const prevs = bar.querySelectorAll('[data-page-prev]');
        const nexts = bar.querySelectorAll('[data-page-next]');
        const start = (this._page - 1) * this._pageSize + 1;
        const end   = Math.min(this._page * this._pageSize, totalItems);
        if (info) info.textContent = `${start}–${end} de ${totalItems}`;

        const multiPage = totalPages > 1;
        prevs.forEach(b => { b.disabled = this._page <= 1; b.classList.toggle('invisible', !multiPage); });
        nexts.forEach(b => { b.disabled = this._page >= totalPages; b.classList.toggle('invisible', !multiPage); });
        if (info) info.classList.toggle('invisible', !multiPage);
    }

    _refreshClientSelector() {
        const sel = document.getElementById('client-id-select');
        if (!sel) return;
        const current = sel.value;
        sel.innerHTML = '<option value="">Sem cliente vinculado</option>';
        state.clients.forEach(c => {
            const opt = document.createElement('option');
            opt.value     = c.id;
            opt.innerText = `${c.name} (${c.docFormatted || c.doc})`;
            sel.appendChild(opt);
        });
        if (current) sel.value = current;
    }

    async togglePaid(id) {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        const item = state.transactions.find(t => t.id === id);
        if (item) await TransactionModel.togglePaid(uid, item, this._activeSpaceId());
    }

    confirmDelete(id) {
        const t = state.transactions.find(tx => tx.id === id);

        if (t?.subscriptionId) {
            ModalView.openConfirmModal({
                title:        'Eliminar Lançamento',
                htmlMessage:  `Lançamento da assinatura <strong>${esc(t.desc || 'esta assinatura')}</strong>.<br><span class="text-xs text-slate-400">O que deseja eliminar?</span>`,
                confirmLabel: 'Só este lançamento',
                confirmClass: 'w-full py-4 bg-amber-500 text-white font-bold rounded-2xl transition hover:bg-amber-600',
                onConfirm:    () => this.delete(id),
                extraButtons: [{
                    label:     'Este e todos os futuros (cancelar assinatura)',
                    className: 'w-full py-4 bg-rose-600 text-white font-bold rounded-2xl transition hover:bg-rose-700',
                    onClick:   () => this._deleteThisAndFutureSubscription(t)
                }]
            });
            return;
        }

        if (t?.installmentGroupId) {
            const baseDesc = (t.desc || '').replace(/\s*\(\d+\/\d+\)$/, '');
            ModalView.openConfirmModal({
                title:        'Eliminar Parcela',
                htmlMessage:  `Parcela de <strong>${esc(baseDesc)}</strong>.<br><span class="text-xs text-slate-400">O que deseja eliminar?</span>`,
                confirmLabel: 'Só esta parcela',
                confirmClass: 'w-full py-4 bg-amber-500 text-white font-bold rounded-2xl transition hover:bg-amber-600',
                onConfirm:    () => this.delete(id),
                extraButtons: [{
                    label:     'Esta e as parcelas seguintes',
                    className: 'w-full py-4 bg-rose-600 text-white font-bold rounded-2xl transition hover:bg-rose-700',
                    onClick:   () => this._deleteThisAndFutureInstallments(t)
                }]
            });
            return;
        }

        ModalView.openConfirmModal({
            title:        'Confirmar',
            message:      'Desejas apagar este registo?',
            confirmLabel: 'Sim, eliminar',
            onConfirm:    () => this.delete(id)
        });
    }

    async _deleteThisAndFutureSubscription(t) {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        const toDelete = state.transactions.filter(
            tx => tx.subscriptionId === t.subscriptionId && tx.monthKey >= t.monthKey
        );
        await TransactionModel.clearAll(uid, toDelete, this._activeSpaceId());
        await SubscriptionModel.cancel(uid, t.subscriptionId, this._activeSpaceId());
        ModalView.showToast('Lançamentos eliminados e assinatura cancelada.', 'success');
    }

    async _deleteThisAndFutureInstallments(t) {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        const toDelete = state.transactions.filter(
            tx => tx.installmentGroupId === t.installmentGroupId && tx.monthKey >= t.monthKey
        );
        await TransactionModel.clearAll(uid, toDelete, this._activeSpaceId());
        ModalView.showToast(`${toDelete.length} parcela(s) eliminada(s).`, 'success');
    }

    async delete(id) {
        const uid = state.currentUser?.uid;
        if (uid) await TransactionModel.delete(uid, id, this._activeSpaceId());
    }

    /** Apaga APENAS as transações do mês selecionado (corrige bug que apagava todos os meses) */
    async clearSelectedMonth() {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        const mk   = this.getSelectedMonth();
        const list = state.transactions.filter(t => t.monthKey === mk);
        if (!list.length) {
            ModalView.showToast('Não há movimentos neste mês para limpar.');
            return;
        }
        await TransactionModel.clearAll(uid, list, this._activeSpaceId());
        ModalView.showToast(`${list.length} registo(s) de ${DateUtils.monthKeyToLabel(mk)} removidos.`, 'success');
    }

    async addTransaction(data) {
        const uid = state.currentUser?.uid;
        if (!uid) { ModalView.showToast('Erro: utilizador não autenticado.', 'error'); return; }
        try {
            await TransactionModel.add(uid, data, this._activeSpaceId());
            this._checkBudgetAlert(data);
        } catch (e) {
            console.error('Erro ao guardar transação:', e);
            ModalView.showToast('Erro ao guardar: ' + (e.message || e.code || 'verifique a consola.'), 'error');
        }
    }

    /** Alerta proativo quando um gasto atinge >= 80% ou >= 100% da meta mensal da categoria */
    _checkBudgetAlert(data) {
        if (getTxType(data) !== 'expense') return;
        const cat  = data.category;
        const meta = state.budgets?.[cat];
        if (!meta || meta <= 0) return;

        const mk = data.dateKey || DateUtils.toMonthKey(data.date);
        const spent = state.transactions
            .filter(t => t.monthKey === mk && isExpense(t) && t.category === cat)
            .reduce((s, t) => s + t.amount, 0) + (parseFloat(data.amount) || 0);
        const pct = (spent / meta) * 100;

        if (pct >= 100) {
            ModalView.showToast(`⚠️ Meta de ${cat} ultrapassada (${pct.toFixed(0)}%)!`, 'error');
        } else if (pct >= 80) {
            ModalView.showToast(`⚡ Atenção: ${cat} atingiu ${pct.toFixed(0)}% da meta mensal.`, 'info');
        }
    }

    _bindManualForm() {
        const form       = document.getElementById('finance-form');
        const toggleBtn  = document.getElementById('btn-toggle-manual-form');
        const collapse   = document.getElementById('manual-form-collapse');
        const cancelBtn  = document.getElementById('btn-cancel-manual-form');
        const typeSelect = document.getElementById('tx-type');
        const toAccWrap  = document.getElementById('to-account-wrap');

        const openForm = () => {
            collapse?.classList.remove('hidden');
            setTimeout(() => document.getElementById('desc')?.focus(), 80);
        };
        const closeForm = () => collapse?.classList.add('hidden');

        toggleBtn?.addEventListener('click', () => {
            collapse?.classList.contains('hidden') ? openForm() : closeForm();
        });
        cancelBtn?.addEventListener('click', () => { form?.reset(); closeForm(); });

        typeSelect?.addEventListener('change', () => {
            const tp = typeSelect.value;
            this.refreshCategorySelectors(tp);
            toAccWrap?.classList.toggle('hidden', tp !== 'transfer');
        });

        // Aplica regra automática ao sair do campo de descrição
        document.getElementById('desc')?.addEventListener('blur', () => {
            const desc = document.getElementById('desc')?.value?.trim();
            const rule = matchCategorizationRule(desc, state.rules);
            if (!rule) return;
            if (rule.type && typeSelect) {
                typeSelect.value = rule.type;
                this.refreshCategorySelectors(rule.type);
            }
            const catEl  = document.getElementById('category');
            const metEl  = document.getElementById('method');
            const bankEl = document.getElementById('bank-input');
            if (catEl && rule.category)  catEl.value  = rule.category;
            if (metEl && rule.method)    metEl.value  = rule.method;
            if (bankEl && rule.bank && !bankEl.value) bankEl.value = rule.bank;
        });

        if (form) {
            form.onsubmit = async (e) => {
                e.preventDefault();
                const desc         = document.getElementById('desc')?.value?.trim();
                const amount       = parseFloat(document.getElementById('amount')?.value) || 0;
                const type         = document.getElementById('tx-type')?.value || 'expense';
                const category     = document.getElementById('category')?.value || 'Outros';
                const method       = document.getElementById('method')?.value || 'Dinheiro/Pix';
                const bank         = document.getElementById('bank-input')?.value?.trim() || '';
                const place        = document.getElementById('place-input')?.value?.trim() || '';
                const rawInstall   = document.getElementById('installments')?.value;
                const installments = Math.max(1, parseInt(rawInstall, 10) || 1);
                const clientId     = document.getElementById('client-id-select')?.value || '';
                const accountId    = document.getElementById('account-select')?.value || '';
                const toAccountId  = type === 'transfer' ? (document.getElementById('to-account-select')?.value || '') : '';
                const date         = document.getElementById('transaction-date')?.value || DateUtils.today();
                const receiptFile  = document.getElementById('receipt-file')?.files?.[0] || null;

                if (!desc || amount <= 0) {
                    ModalView.showToast('Preenche a descrição e o valor.', 'error');
                    return;
                }

                // Calcula mês da fatura se for cartão de crédito cadastrado com closingDay
                let dateKey = this.getSelectedMonth();
                if (method === 'Cartão' && bank) {
                    const card = state.cards.find(c => c.bankName.toLowerCase() === bank.toLowerCase());
                    if (card?.closingDay) {
                        dateKey = calcBillingMonth(date, card.closingDay);
                    }
                }

                let receiptUrl = '';
                if (receiptFile && state.currentUser?.uid) {
                    try {
                        ModalView.showToast('A enviar comprovante...', 'info');
                        receiptUrl = await ReceiptService.upload(state.currentUser.uid, receiptFile);
                    } catch (err) {
                        ModalView.showToast(err.message || 'Erro ao enviar comprovante.', 'error');
                        return;
                    }
                }

                await this.addTransaction({
                    desc, amount, type, category, method, bank, place,
                    installments, clientId, accountId, toAccountId, receiptUrl, dateKey, date
                });
                form.reset();
                const dateEl = document.getElementById('transaction-date');
                if (dateEl) dateEl.value = DateUtils.today();
                closeForm();

                if (installments > 1) {
                    ModalView.showToast(`${installments} parcelas guardadas!`, 'success');
                } else {
                    ModalView.showToast('Transação guardada!', 'success');
                }
            };
        }

        document.getElementById('btn-clear-month')?.addEventListener('click', () => {
            const label = DateUtils.monthKeyToLabel(this.getSelectedMonth());
            ModalView.openConfirmModal({
                title:        `Limpar ${label}`,
                message:      `Tens a certeza que desejas eliminar todos os registos de ${label}? Outros meses não serão afectados.`,
                confirmLabel: 'Sim, limpar este mês',
                onConfirm:    () => this.clearSelectedMonth()
            });
        });
    }

    _bindImportModal() {
        let _csvItems = [];
        let _pdfFile  = null;

        const switchImportTab = (tab) => {
            ['text', 'csv', 'pdf'].forEach(t => {
                document.getElementById(`import-tab-${t}`)?.classList.toggle('hidden', t !== tab);
            });
            document.querySelectorAll('.import-action-btn').forEach(btn => {
                btn.classList.toggle('hidden', btn.dataset.forTab !== tab);
            });
            document.querySelectorAll('.import-tab-btn').forEach(btn => {
                const active = btn.dataset.importTab === tab;
                btn.classList.toggle('bg-white',          active);
                btn.classList.toggle('text-slate-900',    active);
                btn.classList.toggle('shadow-sm',         active);
                btn.classList.toggle('text-slate-500',   !active);
                btn.classList.toggle('hover:bg-slate-50', !active);
            });
        };

        document.querySelectorAll('.import-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => switchImportTab(btn.dataset.importTab));
        });

        document.getElementById('import-process-btn')?.addEventListener('click', async () => {
            const text = document.getElementById('import-text')?.value?.trim();
            if (text) await this._processAI(text, true);
        });

        const csvInput       = document.getElementById('csv-file-input');
        const csvImportBtn   = document.getElementById('csv-import-btn');
        const csvClearBtn    = document.getElementById('csv-clear-btn');
        const csvPreview     = document.getElementById('csv-preview');
        const csvPreviewList = document.getElementById('csv-preview-list');
        const csvCount       = document.getElementById('csv-count');
        const fmt            = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        const renderCSVPreview = (items) => {
            _csvItems = flagDuplicates(items, state.transactions);
            if (!csvPreview || !csvPreviewList || !csvCount) return;
            csvCount.textContent = _csvItems.length;
            csvPreviewList.innerHTML = _csvItems.map(i => `
                <div class="flex items-center justify-between p-2.5 ${i.isDuplicate ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'} rounded-xl gap-2">
                    <div class="flex-1 min-w-0">
                        <div class="text-xs font-semibold text-slate-800 truncate">
                            ${esc(i.desc)}
                            ${i.isDuplicate ? '<span class="ml-1 text-[9px] font-bold text-amber-700 bg-amber-200 px-1 rounded">Duplicata?</span>' : ''}
                        </div>
                        <div class="text-[10px] text-slate-400">${esc(i.date)} · ${esc(i.category)}${i.bank ? ' · ' + esc(i.bank) : ''}</div>
                    </div>
                    <div class="text-xs font-bold text-slate-900 shrink-0">${fmt(i.amount)}</div>
                </div>`).join('');
            csvPreview.classList.remove('hidden');
            if (csvImportBtn) {
                csvImportBtn.textContent = `Revisar e importar ${_csvItems.length} transação(ões)`;
                csvImportBtn.classList.remove('hidden');
            }
        };

        const clearCSV = () => {
            _csvItems = [];
            if (csvInput)     csvInput.value = '';
            if (csvPreview)   csvPreview.classList.add('hidden');
            if (csvImportBtn) csvImportBtn.classList.add('hidden');
        };

        const handleCSVFile = async (file) => {
            if (!file) return;
            const bank = document.getElementById('csv-bank-name')?.value?.trim() || '';
            try {
                const items = await StatementParser.parseCSV(file, bank);
                renderCSVPreview(items);
            } catch (err) {
                ModalView.showToast(err.message || 'Erro ao processar CSV.', 'error');
            }
        };

        csvInput?.addEventListener('change', () => handleCSVFile(csvInput.files?.[0]));
        csvClearBtn?.addEventListener('click', clearCSV);

        const csvDropzone = document.getElementById('csv-dropzone');
        csvDropzone?.addEventListener('dragover',  (e) => { e.preventDefault(); csvDropzone.classList.add('border-indigo-400', 'bg-indigo-50/50'); });
        csvDropzone?.addEventListener('dragleave', ()  => csvDropzone.classList.remove('border-indigo-400', 'bg-indigo-50/50'));
        csvDropzone?.addEventListener('drop', (e) => {
            e.preventDefault();
            csvDropzone.classList.remove('border-indigo-400', 'bg-indigo-50/50');
            const file = e.dataTransfer?.files?.[0];
            if (file) handleCSVFile(file);
        });

        csvImportBtn?.addEventListener('click', async () => {
            if (!_csvItems.length) { ModalView.showToast('Selecciona um ficheiro CSV primeiro.', 'error'); return; }
            const selected = await ModalView.openImportConfirmModal(_csvItems);
            if (!selected || !selected.length) return;
            const month = this.getSelectedMonth();
            for (const item of selected) {
                await this.addTransaction({
                    desc:     item.desc,
                    amount:   item.amount,
                    type:     item.type || 'expense',
                    category: item.category,
                    method:   item.method,
                    bank:     item.bank,
                    date:     item.date,
                    dateKey:  item.date ? item.date.slice(0, 7) : month
                });
            }
            ModalView.showToast(`${selected.length} transação(ões) importada(s)!`, 'success');
            clearCSV();
            ModalView.closeImportModal();
        });

        /* ── Tab PDF ── */
        const pdfInput   = document.getElementById('pdf-file-input');
        const pdfInfo    = document.getElementById('pdf-file-info');
        const pdfName    = document.getElementById('pdf-file-name');
        const pdfSize    = document.getElementById('pdf-file-size');
        const pdfClear   = document.getElementById('pdf-clear-btn');
        const pdfLoader  = document.getElementById('pdf-loader');
        const pdfProcBtn = document.getElementById('pdf-process-btn');

        const showPDFFile = (file) => {
            _pdfFile = file;
            pdfInfo?.classList.remove('hidden');
            if (pdfName) pdfName.textContent = file.name;
            if (pdfSize) pdfSize.textContent = (file.size / 1024).toFixed(0) + ' KB';
        };
        const clearPDF = () => {
            _pdfFile = null;
            if (pdfInput) pdfInput.value = '';
            pdfInfo?.classList.add('hidden');
        };

        pdfInput?.addEventListener('change', () => { if (pdfInput.files?.[0]) showPDFFile(pdfInput.files[0]); });
        pdfClear?.addEventListener('click', clearPDF);

        const pdfDropzone = document.getElementById('pdf-dropzone');
        pdfDropzone?.addEventListener('dragover',  (e) => { e.preventDefault(); pdfDropzone.classList.add('border-rose-400', 'bg-rose-50/30'); });
        pdfDropzone?.addEventListener('dragleave', ()  => pdfDropzone.classList.remove('border-rose-400', 'bg-rose-50/30'));
        pdfDropzone?.addEventListener('drop', (e) => {
            e.preventDefault();
            pdfDropzone.classList.remove('border-rose-400', 'bg-rose-50/30');
            const file = e.dataTransfer?.files?.[0];
            if (file?.type === 'application/pdf') showPDFFile(file);
            else ModalView.showToast('Por favor selecciona um ficheiro .PDF.', 'error');
        });

        pdfProcBtn?.addEventListener('click', async () => {
            if (!_pdfFile) { ModalView.showToast('Selecciona um ficheiro PDF primeiro.', 'error'); return; }
            pdfLoader?.classList.remove('hidden');
            if (pdfProcBtn) pdfProcBtn.disabled = true;
            try {
                ModalView.showToast('A extrair texto do PDF…', 'info');
                const text = await StatementParser.extractPDFText(_pdfFile);
                const textArea = document.getElementById('import-text');
                if (textArea) textArea.value = text;
                await this._processAI(text, true);
            } catch (err) {
                ModalView.showToast(err.message || 'Erro ao processar PDF.', 'error');
            } finally {
                pdfLoader?.classList.add('hidden');
                if (pdfProcBtn) pdfProcBtn.disabled = false;
            }
        });
    }

    editTransaction(id) {
        const t = state.transactions.find(tx => tx.id === id);
        if (!t) return;

        this._editingId = id;
        const typeEl = document.getElementById('edit-tx-type');
        const txType = getTxType(t);
        if (typeEl) typeEl.value = txType;
        this.refreshCategorySelectors();

        const set = (elId, v) => { const el = document.getElementById(elId); if (el) el.value = v; };
        set('edit-desc',           t.desc     || '');
        set('edit-amount',         t.amount   || '');
        set('edit-category',       t.category || 'Outros');
        set('edit-method',         t.method   || 'Dinheiro/Pix');
        set('edit-bank',           t.bank     || '');
        set('edit-place',          t.place    || '');
        set('edit-account-select', t.accountId || '');
        set('edit-date',           t.date || (t.createdAt ? t.createdAt.slice(0, 10) : DateUtils.today()));
        document.getElementById('edit-transaction-modal')?.classList.remove('hidden');
    }

    _bindEditModal() {
        document.getElementById('edit-tx-type')?.addEventListener('change', () => this.refreshCategorySelectors());
        document.getElementById('edit-save-btn')?.addEventListener('click', () => this._saveEdit());
        document.getElementById('edit-cancel-btn')?.addEventListener('click', () => {
            document.getElementById('edit-transaction-modal')?.classList.add('hidden');
        });
    }

    async _saveEdit() {
        if (!this._editingId || !state.currentUser?.uid) return;
        const desc      = document.getElementById('edit-desc')?.value?.trim();
        const amount    = parseFloat(document.getElementById('edit-amount')?.value);
        const type      = document.getElementById('edit-tx-type')?.value || 'expense';
        const category  = document.getElementById('edit-category')?.value;
        const method    = document.getElementById('edit-method')?.value;
        const bank      = document.getElementById('edit-bank')?.value?.trim() || '';
        const place     = document.getElementById('edit-place')?.value?.trim() || '';
        const accountId = document.getElementById('edit-account-select')?.value || '';
        const date      = document.getElementById('edit-date')?.value || '';

        if (!desc || !amount || amount <= 0) {
            ModalView.showToast('Preenche a descrição e o valor.', 'error');
            return;
        }

        await TransactionModel.update(state.currentUser.uid, this._editingId, {
            desc, amount, type, category, method, bank, place, accountId, date
        }, this._activeSpaceId());
        this._editingId = null;
        document.getElementById('edit-transaction-modal')?.classList.add('hidden');
        ModalView.showToast('Registo actualizado!', 'success');
    }

    _bindSortButtons() {
        this._syncSortStyles();
        document.querySelectorAll('.sort-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this._currentSort = btn.dataset.sort;
                this._page = 1;
                this._syncSortStyles();
                this.refreshDashboard();
            });
        });
    }

    _syncSortStyles() {
        const activeCls   = ['bg-indigo-600', 'text-white', 'shadow-sm'];
        const inactiveCls = ['bg-slate-100',  'text-slate-500', 'hover:bg-slate-200'];
        document.querySelectorAll('.sort-btn').forEach(btn => {
            const isActive = btn.dataset.sort === this._currentSort;
            btn.classList.remove(...activeCls, ...inactiveCls);
            btn.classList.add(...(isActive ? activeCls : inactiveCls));
        });
    }

    _bindFilterPanel() {
        const toggleBtn = document.getElementById('btn-toggle-filters');
        const panel     = document.getElementById('filter-panel');
        const clearBtn  = document.getElementById('btn-clear-filters');
        const badge     = document.getElementById('filter-badge');

        const activeCls   = ['bg-indigo-600', 'text-white'];
        const inactiveCls = ['bg-slate-100',  'text-slate-500', 'hover:bg-slate-200'];

        const syncTypeBtns = () => {
            document.querySelectorAll('.filter-type-btn').forEach(btn => {
                const isActive = btn.dataset.filterType === this._currentType;
                btn.classList.remove(...activeCls, ...inactiveCls);
                btn.classList.add(...(isActive ? activeCls : inactiveCls));
            });
        };

        const updateBadge = () => {
            if (!badge) return;
            let count = 0;
            if (this._currentType !== 'all') count++;
            if (this._searchQuery)           count++;
            badge.textContent = count;
            badge.classList.toggle('hidden', count === 0);
        };

        syncTypeBtns();
        updateBadge();

        toggleBtn?.addEventListener('click', () => {
            panel?.classList.toggle('hidden');
            toggleBtn.classList.toggle('bg-indigo-50');
            toggleBtn.classList.toggle('border-indigo-300');
            toggleBtn.classList.toggle('text-indigo-600');
        });

        document.querySelectorAll('.filter-type-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this._currentType = btn.dataset.filterType;
                this._page = 1;
                syncTypeBtns();
                updateBadge();
                this.refreshDashboard();
            });
        });

        clearBtn?.addEventListener('click', () => {
            this._currentType = 'all';
            this._searchQuery = '';
            this._currentSort = 'newest';
            this._page = 1;
            const searchEl = document.getElementById('history-search');
            if (searchEl) searchEl.value = '';
            syncTypeBtns();
            this._syncSortStyles();
            updateBadge();
            this.refreshDashboard();
        });
    }

    _bindSearchBar() {
        const el = document.getElementById('history-search');
        if (!el) return;
        let debounce;
        el.addEventListener('input', () => {
            clearTimeout(debounce);
            debounce = setTimeout(() => {
                this._searchQuery = el.value;
                this._page = 1;
                this.refreshDashboard();
            }, 220);
        });
    }

    _bindPdfReport() {
        document.getElementById('btn-generate-pdf')?.addEventListener('click', () => {
            const from = document.getElementById('pdf-date-from')?.value || '';
            const to   = document.getElementById('pdf-date-to')?.value   || '';
            ReportService.generate(state.transactions, { from, to }, state.userName || '');
        });
    }

    _bindSummaryActions() {
        document.getElementById('btn-month-summary')?.addEventListener('click', () => {
            const monthFilter = document.getElementById('month-filter');
            const monthLabel  = monthFilter?.options[monthFilter.selectedIndex]?.text || '';
            const monthKey    = this.getSelectedMonth();
            const filtered    = state.transactions.filter(t => t.monthKey === monthKey);
            ModalView.openSummaryModal(DashboardView.generateSummary(filtered, monthLabel));
        });

        document.getElementById('btn-copy-summary')?.addEventListener('click', () => {
            const contentEl = document.getElementById('summary-content');
            if (contentEl) {
                navigator.clipboard.writeText(contentEl.innerText)
                    .then(() => ModalView.showToast('Copiado com sucesso!', 'success'));
            }
        });
    }

    async _processAI(text, isImport) {
        if (isImport) ModalView.setImportLoading(true);
        else ModalView.setAILoading(true);

        await AIService.process(text, {
            onSuccess: async (data) => {
                const items = data.items || [];
                if (!items.length) {
                    ModalView.showToast('IA não conseguiu extrair dados. Tenta ser mais específico.', 'error');
                    DashboardView.setAIStatus(true);
                    return;
                }

                const flagged  = flagDuplicates(items, state.transactions);
                const selected = await ModalView.openImportConfirmModal(flagged);
                if (!selected || !selected.length) {
                    ModalView.showToast('Operação cancelada.');
                    return;
                }

                const selectedMonth = this.getSelectedMonth();
                for (const i of selected) {
                    await this.addTransaction({
                        desc:     i.desc,
                        amount:   i.amount,
                        type:     i.type || 'expense',
                        category: i.category,
                        method:   i.method,
                        place:    i.place || '',
                        dateKey:  selectedMonth,
                        date:     DateUtils.today(),
                        bank:     i.bank
                    });
                }

                ModalView.showToast(`${selected.length} item(s) adicionado(s)!`, 'success');
                if (isImport) ModalView.closeImportModal();
                else { const el = document.getElementById('ai-input'); if (el) el.value = ''; }
                DashboardView.setAIStatus(true);
            },
            onError: (err) => {
                ModalView.showToast(err?.message || 'Erro Gemini.', 'error');
                DashboardView.setAIStatus(false);
            },
            onEnd: () => {
                if (isImport) ModalView.setImportLoading(false);
                else ModalView.setAILoading(false);
            }
        });
    }

    _bindCategoriesManager() {
        const addBtn   = document.getElementById('btn-add-category-manager');
        const addInput = document.getElementById('new-category-manager-input');
        if (!addBtn || !addInput) return;

        const doAdd = async () => {
            const name = addInput.value.trim();
            if (!name) { ModalView.showToast('Escreve o nome da categoria.', 'error'); return; }
            const all = [...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES, ...state.customCategories];
            if (all.some(c => c.toLowerCase() === name.toLowerCase())) {
                ModalView.showToast('Essa categoria já existe.', 'error'); return;
            }
            state.customCategories = [...state.customCategories, name];
            if (state.currentUser?.uid) {
                await UserModel.savePrefs(state.currentUser.uid, { customCategories: state.customCategories });
            }
            addInput.value = '';
            this.refreshCategorySelectors();
            ModalView.showToast(`Categoria "${name}" adicionada!`, 'success');
        };

        addBtn.addEventListener('click', doAdd);
        addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
    }

    _renderCategoriesManager() {
        const container = document.getElementById('categories-manager-list');
        if (!container) return;

        const defaults = [...DEFAULT_EXPENSE_CATEGORIES];
        const allCats  = [...defaults, ...state.customCategories];

        container.innerHTML = allCats.map(cat => {
            const isDefault = defaults.includes(cat);
            if (isDefault) {
                return `
                    <div class="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50">
                        <span class="flex-1 text-sm text-slate-600 font-medium truncate">${esc(cat)}</span>
                        <span class="text-[9px] font-bold text-slate-400 uppercase tracking-wide border border-slate-200 rounded-md px-1.5 py-0.5">Padrão</span>
                    </div>`;
            }
            return `
                <div class="flex items-center gap-2 px-3 py-2 rounded-xl bg-indigo-50/60 border border-indigo-100 group" data-cat-name="${esc(cat)}">
                    <span class="flex-1 text-sm text-slate-800 font-medium truncate cat-label">${esc(cat)}</span>
                    <input type="text" value="${esc(cat)}" class="cat-edit-input hidden flex-1 p-1 text-sm bg-white border border-indigo-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-300">
                    <button class="cat-edit-btn shrink-0 text-slate-400 hover:text-indigo-600 transition text-xs font-bold px-1.5 py-1 rounded-lg hover:bg-indigo-100" title="Editar">✎</button>
                    <button class="cat-save-btn hidden shrink-0 text-xs font-bold px-2 py-1 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition">OK</button>
                    <button class="cat-delete-btn shrink-0 text-slate-300 hover:text-rose-500 transition font-bold text-sm px-1" title="Excluir">✕</button>
                </div>`;
        }).join('');

        container.querySelectorAll('[data-cat-name]').forEach(row => {
            const oldName   = row.dataset.catName;
            const label     = row.querySelector('.cat-label');
            const input     = row.querySelector('.cat-edit-input');
            const editBtn   = row.querySelector('.cat-edit-btn');
            const saveBtn   = row.querySelector('.cat-save-btn');
            const deleteBtn = row.querySelector('.cat-delete-btn');

            editBtn.addEventListener('click', () => {
                label.classList.add('hidden'); input.classList.remove('hidden');
                saveBtn.classList.remove('hidden'); editBtn.classList.add('hidden');
                input.focus(); input.select();
            });

            const doSave = async () => {
                const newName = input.value.trim();
                if (!newName) { ModalView.showToast('O nome não pode estar vazio.', 'error'); return; }
                if (newName.toLowerCase() === oldName.toLowerCase()) {
                    label.classList.remove('hidden'); input.classList.add('hidden');
                    saveBtn.classList.add('hidden');  editBtn.classList.remove('hidden');
                    return;
                }
                const all = [...defaults, ...state.customCategories];
                if (all.some(c => c.toLowerCase() === newName.toLowerCase() && c !== oldName)) {
                    ModalView.showToast('Já existe uma categoria com esse nome.', 'error'); return;
                }
                state.customCategories = state.customCategories.map(c => c === oldName ? newName : c);
                if (state.currentUser?.uid) {
                    await UserModel.savePrefs(state.currentUser.uid, { customCategories: state.customCategories });
                }
                this.refreshCategorySelectors();
                ModalView.showToast(`Categoria renomeada para "${newName}".`, 'success');
            };

            saveBtn.addEventListener('click', doSave);
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSave(); });

            deleteBtn.addEventListener('click', () => {
                ModalView.openConfirmModal({
                    title:        'Excluir Categoria',
                    htmlMessage:  `Tens a certeza que queres excluir <strong>"${esc(oldName)}"</strong>?<br><span class="text-xs text-slate-400">Transações existentes com esta categoria não serão afectadas.</span>`,
                    confirmLabel: 'Sim, excluir',
                    onConfirm: async () => {
                        state.customCategories = state.customCategories.filter(c => c !== oldName);
                        if (state.currentUser?.uid) {
                            await UserModel.savePrefs(state.currentUser.uid, { customCategories: state.customCategories });
                        }
                        this.refreshCategorySelectors();
                        ModalView.showToast(`Categoria "${oldName}" removida.`, 'success');
                    }
                });
            });
        });
    }

    _bindAutocomplete() {
        const input    = document.getElementById('desc');
        const dropdown = document.getElementById('desc-autocomplete');
        if (!input || !dropdown) return;
        const hide = () => dropdown.classList.add('hidden');

        input.addEventListener('input', () => {
            const val = input.value.trim().toLowerCase();
            if (val.length < 2) { hide(); return; }
            const freqMap = {};
            state.transactions.forEach(t => {
                if (!t.desc) return;
                if (t.desc.toLowerCase().includes(val)) freqMap[t.desc] = (freqMap[t.desc] || 0) + 1;
            });
            const suggestions = Object.entries(freqMap).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([d]) => d);
            if (!suggestions.length) { hide(); return; }

            dropdown.innerHTML = suggestions.map(d =>
                `<button type="button" data-ac="${esc(d)}"
                    class="w-full text-left px-4 py-2.5 hover:bg-indigo-50 text-sm text-slate-700 truncate transition">${esc(d)}</button>`
            ).join('');
            dropdown.classList.remove('hidden');
        });

        dropdown.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-ac]');
            if (btn) { input.value = btn.dataset.ac; hide(); input.focus(); }
        });

        document.addEventListener('click', (e) => {
            if (!input.contains(e.target) && !dropdown.contains(e.target)) hide();
        }, true);
        input.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    }

    _bindPagination() {
        const bar = document.getElementById('pagination-bar');
        if (!bar) return;
        bar.addEventListener('click', (e) => {
            if (e.target.closest('[data-page-prev]') && this._page > 1) {
                this._page--;
                this.refreshDashboard();
            }
            if (e.target.closest('[data-page-next]')) {
                this._page++;
                this.refreshDashboard();
            }
        });
        document.getElementById('page-size-select')?.addEventListener('change', (e) => {
            this._pageSize = parseInt(e.target.value, 10) || 20;
            this._page     = 1;
            this.refreshDashboard();
        });
    }
}
