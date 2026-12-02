/**
 * OpenFinanceController — gere ligação ao Pluggy.ai (Open Finance Brasil)
 * com deduplicação automática antes de importar.
 */
import { OpenFinanceService } from '../services/OpenFinanceService.js';
import { flagDuplicates }     from '../services/DeduplicationService.js';
import { ModalView }          from '../views/ModalView.js';
import { DateUtils }          from '../utils/DateUtils.js';
import { esc }                from '../utils/sanitize.js';
import { pluggyConfig, USE_CLOUD_FUNCTIONS } from '../config.js';
import { state }              from '../state.js';

const PLUGGY_SDK_URLS = [
    'https://cdn.pluggy.ai/pluggy-connect/latest/pluggy-connect.js',
    'https://cdn.pluggy.ai/pluggy-connect/v2.7.0/pluggy-connect.js',
    'https://cdn.jsdelivr.net/npm/pluggy-connect-sdk@latest/dist/pluggy-connect.min.js',
    'https://unpkg.com/pluggy-connect-sdk@latest/dist/pluggy-connect.min.js',
];

export class OpenFinanceController {
    constructor({ onImport }) {
        this.onImport  = onImport;
        this._itemId   = null;
        this._accounts = [];
    }

    init() {
        document.getElementById('btn-open-finance')?.addEventListener('click', () => this.openModal());
        document.getElementById('openfinance-connect-btn')?.addEventListener('click', () => this._connectBank());
        document.getElementById('openfinance-import-btn')?.addEventListener('click', () => this._importSelected());
        document.getElementById('openfinance-disconnect-btn')?.addEventListener('click', () => this._disconnect());
        document.getElementById('openfinance-modal-close')?.addEventListener('click', () => this.closeModal());

        const mk      = DateUtils.currentMonth();
        const lastDay = DateUtils.lastDayOfMonth(mk);
        const fromEl  = document.getElementById('openfinance-date-from');
        const toEl    = document.getElementById('openfinance-date-to');
        if (fromEl) fromEl.value = `${mk}-01`;
        if (toEl)   toEl.value   = `${mk}-${String(lastDay).padStart(2, '0')}`;
    }

    openModal() {
        document.getElementById('openfinance-modal')?.classList.remove('hidden');
        this._syncUI();
        this._checkConfig();
    }

    closeModal() {
        document.getElementById('openfinance-modal')?.classList.add('hidden');
    }

    _checkConfig() {
        const warning = document.getElementById('openfinance-config-warning');
        if (!warning) return;
        const missing = !USE_CLOUD_FUNCTIONS && (!pluggyConfig.clientId || !pluggyConfig.clientSecret);
        warning.classList.toggle('hidden', !missing);
    }

    _syncUI() {
        const stepConnect  = document.getElementById('openfinance-step-connect');
        const stepAccounts = document.getElementById('openfinance-step-accounts');
        if (this._itemId && this._accounts.length) {
            stepConnect?.classList.add('hidden');
            stepAccounts?.classList.remove('hidden');
            this._renderAccounts();
        } else {
            stepConnect?.classList.remove('hidden');
            stepAccounts?.classList.add('hidden');
        }
    }

    _renderAccounts() {
        const list = document.getElementById('openfinance-accounts-list');
        if (!list) return;
        list.innerHTML = this._accounts.map(acc => {
            const balance   = (acc.balance || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
            const typeLabel = { BANK: 'Conta Corrente', SAVINGS: 'Poupança', CREDIT: 'Cartão de Crédito' }[acc.type] || acc.type;
            return `
                <label class="flex items-center gap-3 p-3 bg-slate-50 rounded-xl cursor-pointer hover:bg-indigo-50 transition-colors border border-transparent hover:border-indigo-100">
                    <input type="checkbox" value="${esc(acc.id)}" data-bank="${esc(acc.name)}" class="openfinance-acc-check w-4 h-4 accent-indigo-600" checked>
                    <div class="flex-1 min-w-0">
                        <div class="font-semibold text-sm text-slate-800 truncate">${esc(acc.name)}</div>
                        <div class="text-xs text-slate-400">${esc(typeLabel)}</div>
                    </div>
                    <span class="text-sm font-bold text-slate-700 shrink-0 money-value">${balance}</span>
                </label>`;
        }).join('');
    }

    async _connectBank() {
        const btn    = document.getElementById('openfinance-connect-btn');
        const status = document.getElementById('openfinance-status');
        const setStatus = (msg) => { if (status) status.innerText = msg; };

        try {
            if (btn) { btn.disabled = true; btn.innerText = 'A conectar...'; }
            setStatus('A autenticar com Pluggy...');
            const connectToken = await OpenFinanceService.getConnectToken();
            setStatus('A abrir janela segura do banco...');
            await this._loadPluggySDK();

            const instance = new window.PluggyConnect({
                connectToken,
                onSuccess: async ({ item }) => {
                    this._itemId = item.id;
                    setStatus('Banco ligado! A carregar contas...');
                    this._accounts = await OpenFinanceService.getAccounts(item.id);
                    this._syncUI();
                    setStatus(`${this._accounts.length} conta(s) ligada(s). Seleciona e importa.`);
                },
                onError: ({ error }) => {
                    ModalView.showToast('Erro na conexão: ' + (error?.message || error), 'error');
                    setStatus('Erro ao conectar. Tenta novamente.');
                },
                onClose: () => { if (!this._itemId) setStatus(''); }
            });

            if (typeof instance.open === 'function')       instance.open();
            else if (typeof instance.init === 'function')  instance.init();
            else throw new Error('SDK Pluggy sem método de abertura reconhecido.');
        } catch (e) {
            ModalView.showToast(e.message, 'error');
            setStatus('');
        } finally {
            if (btn) { btn.disabled = false; btn.innerText = 'Conectar Banco'; }
        }
    }

    _loadPluggySDK() {
        return new Promise((resolve, reject) => {
            if (window.PluggyConnect) { resolve(); return; }
            let idx = 0;
            const tryNext = () => {
                if (idx >= PLUGGY_SDK_URLS.length) {
                    reject(new Error('Não foi possível carregar o SDK do Pluggy.'));
                    return;
                }
                const s   = document.createElement('script');
                const url = PLUGGY_SDK_URLS[idx++];
                s.src     = url;
                s.onload  = () => window.PluggyConnect ? resolve() : (s.remove(), tryNext());
                s.onerror = () => { s.remove(); tryNext(); };
                document.head.appendChild(s);
            };
            tryNext();
        });
    }

    _disconnect() {
        this._itemId   = null;
        this._accounts = [];
        this._syncUI();
        const status = document.getElementById('openfinance-status');
        if (status) status.innerText = '';
    }

    async _importSelected() {
        const checked = [...document.querySelectorAll('.openfinance-acc-check:checked')];
        if (!checked.length) { ModalView.showToast('Seleciona pelo menos uma conta.', 'error'); return; }

        const from = document.getElementById('openfinance-date-from')?.value;
        const to   = document.getElementById('openfinance-date-to')?.value;
        if (!from || !to) { ModalView.showToast('Define o período de importação.', 'error'); return; }
        if (from > to)    { ModalView.showToast('A data inicial não pode ser posterior à final.', 'error'); return; }

        const btn    = document.getElementById('openfinance-import-btn');
        const status = document.getElementById('openfinance-status');

        try {
            if (btn) { btn.disabled = true; btn.innerText = 'A importar...'; }
            if (status) status.innerText = 'A buscar transações...';

            let all = [];
            for (const el of checked) {
                const txns = await OpenFinanceService.getTransactions(el.value, from, to);
                all = [...all, ...txns.map(t => OpenFinanceService.normalize(t, el.dataset.bank || ''))];
            }

            if (!all.length) {
                ModalView.showToast('Nenhuma transação encontrada no período.', 'error');
                return;
            }

            const flagged  = flagDuplicates(all, state.transactions);
            const selected = await ModalView.openImportConfirmModal(flagged);
            if (!selected || !selected.length) { ModalView.showToast('Importação cancelada.'); return; }

            for (const t of selected) {
                if (t.amount > 0) await this.onImport(t);
            }

            ModalView.showToast(`${selected.length} transação(ões) importada(s) com sucesso!`, 'success');
            this.closeModal();
        } catch (e) {
            ModalView.showToast(e.message, 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerText = 'Importar Transações'; }
            if (status) status.innerText = '';
        }
    }
}
