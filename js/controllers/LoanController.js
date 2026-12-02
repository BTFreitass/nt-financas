/**
 * LoanController — gere empréstimos com direção (A Receber / A Pagar),
 * juros simples ou compostos (Tabela Price), progresso de parcelas e liquidação automática.
 */
import { LoanModel }        from '../models/LoanModel.js';
import { TransactionModel } from '../models/TransactionModel.js';
import { ModalView }        from '../views/ModalView.js';
import { DateUtils }        from '../utils/DateUtils.js';
import { esc }              from '../utils/sanitize.js';
import { state }            from '../state.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export class LoanController {
    constructor({ getSelectedMonth } = {}) {
        this._loans           = [];
        this._uid             = null;
        this._unsubscribe     = null;
        this._editingId       = null;
        this.getSelectedMonth = getSelectedMonth || (() => DateUtils.currentMonth());
    }

    _activeSpaceId() {
        return (state.viewMode === 'shared' && state.sharedSpaceId) ? state.sharedSpaceId : null;
    }

    init() {
        this._bindFormToggle();
        this._bindFormSave();
        this._bindRetroactiveCalc();
        this._bindEditModal();
    }

    startSync(uid) {
        this._uid = uid;
        if (this._unsubscribe) this._unsubscribe();
        this._unsubscribe = LoanModel.subscribe(uid, loans => {
            this._loans = loans;
            state.loans = loans;
            this._renderLoans();
        }, this._activeSpaceId(), (err) => {
            ModalView.showToast('Erro ao carregar empréstimos' + (err?.code ? ` (${err.code})` : '') + '.', 'error');
        });
    }

    restartSync() { if (this._uid) this.startSync(this._uid); }

    stopSync() {
        if (this._unsubscribe) { this._unsubscribe(); this._unsubscribe = null; }
        this._loans = [];
        state.loans = [];
        this._renderLoans();
    }

    _bindFormToggle() {
        document.getElementById('btn-open-loan-form')?.addEventListener('click', () => {
            document.getElementById('loan-form')?.classList.toggle('hidden');
        });
        document.getElementById('loan-form-cancel')?.addEventListener('click', () => {
            document.getElementById('loan-form')?.classList.add('hidden');
            this._clearForm();
        });
    }

    _bindFormSave() {
        document.getElementById('loan-form-save')?.addEventListener('click', () => this._createLoan());
    }

    _bindRetroactiveCalc() {
        const calc = () => {
            const start  = document.getElementById('loan-start-date')?.value;
            const due    = document.getElementById('loan-due-date')?.value;
            const hintEl = document.getElementById('loan-installments-hint');
            const instEl = document.getElementById('loan-installments');
            if (start && due && start <= due) {
                const n = DateUtils.monthsBetween(start, due);
                if (instEl && !instEl.value) instEl.value = n;
                if (hintEl) { hintEl.textContent = `${n} mês(es) entre as datas`; hintEl.classList.remove('hidden'); }
            } else if (hintEl) {
                hintEl.classList.add('hidden');
            }
        };
        document.getElementById('loan-start-date')?.addEventListener('change', calc);
        document.getElementById('loan-due-date')?.addEventListener('change', calc);
    }

    _bindEditModal() {
        document.getElementById('loan-edit-save')?.addEventListener('click', () => this._saveEdit());
        document.getElementById('loan-edit-cancel')?.addEventListener('click', () => {
            document.getElementById('loan-edit-modal')?.classList.add('hidden');
            this._editingId = null;
        });
    }

    _clearForm() {
        ['loan-debtor','loan-amount','loan-interest','loan-start-date','loan-due-date',
         'loan-installments','loan-payment-day','loan-notes'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        document.getElementById('loan-installments-hint')?.classList.add('hidden');
    }

    async _createLoan() {
        const uid          = state.currentUser?.uid;
        const debtor       = document.getElementById('loan-debtor')?.value?.trim();
        const amount       = parseFloat(document.getElementById('loan-amount')?.value);
        const rate         = parseFloat(document.getElementById('loan-interest')?.value) || 0;
        const interestType = document.getElementById('loan-interest-type')?.value || 'simple';
        const direction    = document.getElementById('loan-direction')?.value || 'lent';
        const start        = document.getElementById('loan-start-date')?.value || '';
        const due          = document.getElementById('loan-due-date')?.value   || '';
        const paymentType  = document.getElementById('loan-payment-type')?.value || 'Saldo';
        const paymentDay   = parseInt(document.getElementById('loan-payment-day')?.value) || null;
        const method       = document.getElementById('loan-method')?.value || 'Dinheiro';
        const notes        = document.getElementById('loan-notes')?.value?.trim() || '';

        if (!uid || !debtor) { ModalView.showToast('Indica o nome do devedor/credor.', 'error'); return; }
        if (!amount || amount <= 0) { ModalView.showToast('Indica um valor válido.', 'error'); return; }

        const manualInst = parseInt(document.getElementById('loan-installments')?.value);
        let installments = manualInst > 0 ? manualInst : 1;
        if (start && due && start <= due && !(manualInst > 0)) {
            installments = DateUtils.monthsBetween(start, due);
        }

        await LoanModel.add(uid, {
            debtor, amount, interestRate: rate, interestType, direction,
            startDate: start, dueDate: due, installments, paymentDay, paymentType, method, notes
        }, this._activeSpaceId());

        document.getElementById('loan-form')?.classList.add('hidden');
        this._clearForm();
        ModalView.showToast(`Empréstimo de ${fmt(amount)} (${debtor}) registado!`, 'success');
    }

    _openEditModal(loan) {
        this._editingId = loan.id;
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('loan-edit-debtor',        loan.debtor       || '');
        set('loan-edit-amount',        loan.amount       || '');
        set('loan-edit-interest',      loan.interestRate || '');
        set('loan-edit-interest-type', loan.interestType || 'simple');
        set('loan-edit-direction',     loan.direction    || 'lent');
        set('loan-edit-start',         loan.startDate    || '');
        set('loan-edit-due',           loan.dueDate      || '');
        set('loan-edit-installments',  loan.installments || 1);
        set('loan-edit-payment-day',   loan.paymentDay   || '');
        set('loan-edit-payment-type',  loan.paymentType  || 'Saldo');
        set('loan-edit-method',        loan.method       || 'Dinheiro');
        set('loan-edit-notes',         loan.notes        || '');
        document.getElementById('loan-edit-modal')?.classList.remove('hidden');
    }

    async _saveEdit() {
        if (!this._editingId) return;
        const uid = state.currentUser?.uid;
        if (!uid) return;

        const debtor       = document.getElementById('loan-edit-debtor')?.value?.trim();
        const amount       = parseFloat(document.getElementById('loan-edit-amount')?.value);
        const rate         = parseFloat(document.getElementById('loan-edit-interest')?.value) || 0;
        const interestType = document.getElementById('loan-edit-interest-type')?.value || 'simple';
        const direction    = document.getElementById('loan-edit-direction')?.value || 'lent';
        const start        = document.getElementById('loan-edit-start')?.value || '';
        const due          = document.getElementById('loan-edit-due')?.value   || '';
        const installments = parseInt(document.getElementById('loan-edit-installments')?.value) || 1;
        const paymentDay   = parseInt(document.getElementById('loan-edit-payment-day')?.value)  || null;
        const paymentType  = document.getElementById('loan-edit-payment-type')?.value || 'Saldo';
        const method       = document.getElementById('loan-edit-method')?.value || 'Dinheiro';
        const notes        = document.getElementById('loan-edit-notes')?.value?.trim() || '';

        if (!debtor || !amount || amount <= 0) {
            ModalView.showToast('Preenche os campos obrigatórios.', 'error'); return;
        }

        const total        = LoanModel.calcTotal(amount, rate, start, due, { interestType, installments });
        const installValue = total / installments;

        await LoanModel.update(uid, this._editingId, {
            debtor, amount, interestRate: rate, interestType, direction,
            startDate: start, dueDate: due, installments, installValue,
            paymentDay, paymentType, method, notes
        }, this._activeSpaceId());

        document.getElementById('loan-edit-modal')?.classList.add('hidden');
        this._editingId = null;
        ModalView.showToast('Empréstimo actualizado!', 'success');
    }

    _renderLoans() {
        const container = document.getElementById('loans-list');
        if (!container) return;

        if (!this._loans.length) {
            container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-4">Sem empréstimos registados.</p>`;
            return;
        }

        const currentMonthKey = this.getSelectedMonth();
        const today           = DateUtils.today();

        const pendingLent     = this._loans.filter(l => (l.direction || 'lent') === 'lent' && !(l.paidMonths || []).includes(currentMonthKey));
        const pendingBorrowed = this._loans.filter(l => l.direction === 'borrowed' && !(l.paidMonths || []).includes(currentMonthKey));

        const sumInstall = (arr) => arr.reduce((s, l) => {
            const t = LoanModel.calcTotal(l.amount, l.interestRate, l.startDate, l.dueDate, {
                interestType: l.interestType || 'simple', installments: l.installments || 1
            });
            return s + t / (l.installments || 1);
        }, 0);

        const summary = `
            <div class="grid grid-cols-2 gap-2 mb-4">
                <div class="bg-emerald-50 border border-emerald-100 rounded-2xl px-3 py-2.5">
                    <div class="text-[9px] font-bold text-emerald-600 uppercase">A Receber (${pendingLent.length})</div>
                    <div class="text-sm font-bold text-emerald-700 money-value">${fmt(sumInstall(pendingLent))}</div>
                </div>
                <div class="bg-rose-50 border border-rose-100 rounded-2xl px-3 py-2.5">
                    <div class="text-[9px] font-bold text-rose-600 uppercase">A Pagar (${pendingBorrowed.length})</div>
                    <div class="text-sm font-bold text-rose-700 money-value">${fmt(sumInstall(pendingBorrowed))}</div>
                </div>
            </div>`;

        container.innerHTML = summary + this._loans.map(loan => {
            const total        = LoanModel.calcTotal(loan.amount, loan.interestRate, loan.startDate, loan.dueDate, {
                interestType: loan.interestType || 'simple', installments: loan.installments || 1
            });
            const installments = loan.installments || 1;
            const installValue = total / installments;
            const paidCount    = (loan.paidMonths || []).length;
            const remaining    = LoanModel.calcRemaining(loan);
            const isPaid       = (loan.paidMonths || []).includes(currentMonthKey);
            const overdue      = loan.dueDate && !isPaid && loan.dueDate < today;
            const hasInt       = (loan.interestRate || 0) > 0;
            const isBorrowed   = loan.direction === 'borrowed';

            const dirBadge = isBorrowed
                ? `<span class="px-1.5 py-0.5 text-[10px] font-bold rounded-lg bg-rose-100 text-rose-700">A Pagar</span>`
                : `<span class="px-1.5 py-0.5 text-[10px] font-bold rounded-lg bg-emerald-100 text-emerald-700">A Receber</span>`;

            const installBadge = installments > 1
                ? `<span class="px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-lg text-[10px] font-bold">${paidCount}/${installments} · ${fmt(installValue)}</span>` : '';

            const payDayBadge = loan.paymentDay
                ? `<span class="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded-lg text-[10px] font-semibold">dia ${loan.paymentDay}</span>` : '';

            return `
            <div class="flex items-start gap-3 p-3 rounded-2xl mb-2 ${isPaid ? 'bg-emerald-50/50 opacity-70' : overdue ? 'bg-rose-50' : 'bg-slate-50'}">
                <button data-loan-toggle="${esc(loan.id)}" data-loan-month-paid="${isPaid}" data-loan-month-key="${esc(currentMonthKey)}"
                    class="mt-0.5 w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center transition hover:scale-110
                    ${isPaid ? 'bg-emerald-500 border-emerald-500 text-white' : overdue ? 'border-rose-400' : 'border-slate-300'}">
                    ${isPaid ? '<svg class="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                </button>
                <div class="flex-1 min-w-0">
                    <div class="flex justify-between items-start gap-2">
                        <div class="min-w-0 flex-1">
                            <div class="text-sm font-bold ${isPaid ? 'line-through text-slate-400' : 'text-slate-800'}">${esc(loan.debtor)}</div>
                            <div class="text-[10px] text-slate-400 mt-0.5">
                                ${esc(loan.method)} · ${DateUtils.toBR(loan.startDate)}${loan.dueDate ? ` → ${DateUtils.toBR(loan.dueDate)}` : ''}
                                ${overdue ? '<span class="text-rose-500 font-bold ml-1">VENCIDO</span>' : ''}
                            </div>
                            <div class="flex flex-wrap gap-1 mt-1.5">${dirBadge}${installBadge}${payDayBadge}</div>
                            ${loan.notes ? `<div class="text-[10px] text-slate-400 mt-0.5 italic truncate">${esc(loan.notes)}</div>` : ''}
                        </div>
                        <div class="text-right shrink-0">
                            <div class="text-sm font-bold money-value ${isPaid ? 'text-emerald-600' : overdue ? 'text-rose-600' : 'text-slate-900'}">${fmt(total)}</div>
                            ${hasInt ? `<div class="text-[10px] text-slate-400">${loan.interestRate}%/mês (${loan.interestType === 'compound' ? 'Price' : 'simples'})</div>` : ''}
                            ${installments > 1 ? `<div class="text-[10px] text-slate-400 money-value">Resta: ${fmt(remaining)}</div>` : ''}
                        </div>
                    </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    <button data-loan-edit="${esc(loan.id)}" class="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-indigo-500 hover:bg-indigo-50 transition">✎</button>
                    <button data-loan-delete="${esc(loan.id)}" class="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition font-bold">✕</button>
                </div>
            </div>`;
        }).join('');

        container.querySelectorAll('[data-loan-toggle]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const uid         = state.currentUser?.uid;
                const loanId      = btn.dataset.loanToggle;
                const isPaidMonth = btn.dataset.loanMonthPaid === 'true';
                const monthKey    = btn.dataset.loanMonthKey;
                if (!uid) return;

                await LoanModel.togglePaidForMonth(uid, loanId, isPaidMonth, monthKey, this._activeSpaceId());

                const loan = this._loans.find(l => l.id === loanId);
                if (!isPaidMonth && loan && loan.paymentType === 'Crédito') {
                    const total        = LoanModel.calcTotal(loan.amount, loan.interestRate, loan.startDate, loan.dueDate, {
                        interestType: loan.interestType || 'simple', installments: loan.installments || 1
                    });
                    const installValue = total / (loan.installments || 1);
                    const isBorrowed   = loan.direction === 'borrowed';
                    await TransactionModel.add(uid, {
                        desc:     `Parcela Empréstimo — ${loan.debtor}`,
                        amount:   installValue,
                        type:     isBorrowed ? 'expense' : 'income',
                        category: isBorrowed ? 'Outros' : 'Reembolso',
                        method:   loan.method || 'Dinheiro/Pix',
                        bank:     '',
                        dateKey:  monthKey,
                        date:     DateUtils.today(),
                        loanId
                    }, this._activeSpaceId());
                    ModalView.showToast(`Lançamento de ${fmt(installValue)} criado automaticamente.`, 'success');
                }
            });
        });

        container.querySelectorAll('[data-loan-edit]').forEach(btn => {
            btn.addEventListener('click', () => {
                const loan = this._loans.find(l => l.id === btn.dataset.loanEdit);
                if (loan) this._openEditModal(loan);
            });
        });

        container.querySelectorAll('[data-loan-delete]').forEach(btn => {
            btn.addEventListener('click', () => {
                const uid    = state.currentUser?.uid;
                const loanId = btn.dataset.loanDelete;
                const loan   = this._loans.find(l => l.id === loanId);
                if (!uid || !loan) return;

                const currentMonthKey = this.getSelectedMonth();
                const isPaidThisMonth = (loan.paidMonths || []).includes(currentMonthKey);

                ModalView.openConfirmModal({
                    title:        'Eliminar Empréstimo',
                    htmlMessage:  `Empréstimo de <strong>${esc(loan.debtor)}</strong>.<br><span class="text-xs text-slate-400">O que deseja eliminar?</span>`,
                    confirmLabel: 'Só este mês (reverter pagamento)',
                    confirmClass: isPaidThisMonth
                        ? 'w-full py-4 bg-amber-500 text-white font-bold rounded-2xl transition hover:bg-amber-600'
                        : 'w-full py-4 bg-slate-200 text-slate-400 font-bold rounded-2xl cursor-not-allowed',
                    onConfirm: isPaidThisMonth
                        ? () => LoanModel.togglePaidForMonth(uid, loanId, true, currentMonthKey, this._activeSpaceId())
                        : null,
                    extraButtons: [{
                        label:     'Apagar empréstimo completo',
                        className: 'w-full py-4 bg-rose-600 text-white font-bold rounded-2xl transition hover:bg-rose-700',
                        onClick:   () => LoanModel.delete(uid, loanId, this._activeSpaceId())
                    }]
                });
            });
        });
    }
}
