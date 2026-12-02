/**
 * RuleController — gere regras de categorização automática por palavra-chave.
 */
import { RuleModel } from '../models/RuleModel.js';
import { ModalView } from '../views/ModalView.js';
import { state } from '../state.js';
import { esc } from '../utils/sanitize.js';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from '../config.js';

export class RuleController {
    constructor() {
        this._unsubscribe = null;
    }

    init() {
        document.getElementById('btn-add-rule')?.addEventListener('click', () => this._addRule());
        this.refreshCategorySelect();
    }

    startSync(uid) {
        if (!uid) return;
        if (this._unsubscribe) this._unsubscribe();
        this._unsubscribe = RuleModel.subscribe(uid, (rules) => {
            state.rules = rules;
            this.render();
        });
        state.unsubscribeRules = this._unsubscribe;
    }

    stopSync() {
        if (this._unsubscribe) { this._unsubscribe(); this._unsubscribe = null; }
        state.unsubscribeRules = null;
        state.rules = [];
        this.render();
    }

    refreshCategorySelect() {
        const sel = document.getElementById('rule-category');
        if (!sel) return;
        const cats = [...new Set([...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES, ...(state.customCategories || [])])];
        sel.innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    }

    async _addRule() {
        const uid      = state.currentUser?.uid;
        const pattern  = document.getElementById('rule-pattern')?.value?.trim();
        const category = document.getElementById('rule-category')?.value || 'Outros';
        const method   = document.getElementById('rule-method')?.value || '';
        const bank     = document.getElementById('rule-bank')?.value?.trim() || '';
        const type     = document.getElementById('rule-type')?.value || 'expense';

        if (!uid || !pattern) {
            ModalView.showToast('Indica a palavra-chave da regra (ex: UBER, IFOOD).', 'error');
            return;
        }
        await RuleModel.add(uid, { pattern, category, method, bank, type });
        ['rule-pattern', 'rule-bank'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        ModalView.showToast(`Regra "${pattern}" criada!`, 'success');
    }

    render() {
        const container = document.getElementById('rules-list');
        if (!container) return;

        if (!state.rules.length) {
            container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-3">Sem regras automáticas. Cria uma para categorizar lançamentos e extratos automaticamente.</p>`;
            return;
        }

        container.innerHTML = state.rules.map(r => `
            <div class="flex items-center justify-between bg-slate-50 rounded-xl px-3 py-2.5 mb-2 text-xs">
                <div class="min-w-0 pr-2">
                    <span class="font-mono font-bold text-indigo-600">"${esc(r.pattern)}"</span>
                    <span class="text-slate-400 mx-1">→</span>
                    <span class="font-semibold text-slate-700">${esc(r.category)}</span>
                    ${r.method ? `<span class="text-slate-400"> · ${esc(r.method)}</span>` : ''}
                    ${r.bank   ? `<span class="text-slate-400"> · ${esc(r.bank)}</span>` : ''}
                </div>
                <button data-rule-del="${esc(r.id)}" class="text-slate-300 hover:text-rose-500 font-bold px-1">✕</button>
            </div>
        `).join('');

        container.querySelectorAll('[data-rule-del]').forEach(btn => {
            btn.addEventListener('click', () => {
                const uid = state.currentUser?.uid;
                if (uid) RuleModel.delete(uid, btn.dataset.ruleDel);
            });
        });
    }
}
