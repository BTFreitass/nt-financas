/**
 * AccountController — gere contas/carteiras bancárias com saldo contínuo e transferências.
 */
import { AccountModel, calcAccountBalances } from '../models/AccountModel.js';
import { ModalView } from '../views/ModalView.js';
import { state } from '../state.js';
import { esc } from '../utils/sanitize.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const TYPE_LABELS = {
    checking:   'Conta Corrente',
    savings:    'Poupança',
    cash:       'Dinheiro',
    investment: 'Investimentos'
};

export class AccountController {
    constructor({ onAccountsChange } = {}) {
        this.onAccountsChange = onAccountsChange;
        this._unsubscribe     = null;
    }

    init() {
        document.getElementById('btn-open-account-form')?.addEventListener('click', () => {
            document.getElementById('account-form')?.classList.toggle('hidden');
        });
        document.getElementById('account-form-cancel')?.addEventListener('click', () => {
            document.getElementById('account-form')?.classList.add('hidden');
        });
        document.getElementById('account-form-save')?.addEventListener('click', () => this._createAccount());
    }

    startSync(uid) {
        if (!uid) return;
        if (this._unsubscribe) this._unsubscribe();
        this._unsubscribe = AccountModel.subscribe(uid, (accounts) => {
            state.accounts = accounts;
            this.render();
            this.refreshSelectors();
            if (this.onAccountsChange) this.onAccountsChange();
        });
        state.unsubscribeAccounts = this._unsubscribe;
    }

    stopSync() {
        if (this._unsubscribe) { this._unsubscribe(); this._unsubscribe = null; }
        state.unsubscribeAccounts = null;
        state.accounts = [];
        this.render();
        this.refreshSelectors();
    }

    async _createAccount() {
        const uid  = state.currentUser?.uid;
        const name = document.getElementById('account-name')?.value?.trim();
        const type = document.getElementById('account-type')?.value || 'checking';
        const bal  = parseFloat(document.getElementById('account-initial')?.value) || 0;
        if (!uid || !name) { ModalView.showToast('Indica o nome da conta.', 'error'); return; }

        await AccountModel.add(uid, { name, type, initialBalance: bal });
        ['account-name', 'account-initial'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        document.getElementById('account-form')?.classList.add('hidden');
        ModalView.showToast(`Conta "${name}" criada!`, 'success');
    }

    render() {
        const container = document.getElementById('accounts-list');
        if (!container) return;

        if (!state.accounts.length) {
            container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-3">Nenhuma conta cadastrada. Cria uma para acompanhar saldo contínuo.</p>`;
            return;
        }

        const balances = calcAccountBalances(state.accounts, state.transactions);
        let total = 0;
        balances.forEach(v => { total += v; });

        container.innerHTML = `
            <div class="flex justify-between items-center bg-indigo-50 border border-indigo-100 rounded-2xl px-4 py-2.5 mb-3">
                <span class="text-[10px] font-bold text-indigo-600 uppercase">Património em Contas</span>
                <span class="text-sm font-bold text-indigo-700 money-value">${fmt(total)}</span>
            </div>
            ${state.accounts.map(acc => {
                const cur = balances.get(acc.id) ?? 0;
                return `
                <div class="flex items-center justify-between bg-slate-50 rounded-2xl px-4 py-3 mb-2">
                    <div class="min-w-0">
                        <div class="text-sm font-bold text-slate-800 truncate">🏦 ${esc(acc.name)}</div>
                        <div class="text-[10px] text-slate-400">${esc(TYPE_LABELS[acc.type] || acc.type)}</div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="text-sm font-bold money-value ${cur >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${fmt(cur)}</span>
                        <button data-acc-delete="${esc(acc.id)}" class="text-slate-300 hover:text-rose-500 font-bold text-xs px-1" title="Remover">✕</button>
                    </div>
                </div>`;
            }).join('')}
        `;

        container.querySelectorAll('[data-acc-delete]').forEach(btn => {
            btn.addEventListener('click', () => {
                const uid = state.currentUser?.uid;
                if (!uid) return;
                ModalView.openConfirmModal({
                    title:        'Remover Conta',
                    message:      'Remover esta conta? As transações associadas não serão apagadas.',
                    confirmLabel: 'Sim, remover',
                    onConfirm:    () => AccountModel.delete(uid, btn.dataset.accDelete)
                });
            });
        });
    }

    refreshSelectors() {
        const ids = ['account-select', 'to-account-select', 'edit-account-select'];
        ids.forEach(id => {
            const sel = document.getElementById(id);
            if (!sel) return;
            const current = sel.value;
            const label = id === 'to-account-select' ? 'Conta de destino' : 'Sem conta vinculada';
            sel.innerHTML = `<option value="">${label}</option>` +
                state.accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
            if (current && state.accounts.some(a => a.id === current)) sel.value = current;
        });
    }
}
