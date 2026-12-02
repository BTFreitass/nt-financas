/**
 * ModalView — funções puras de UI para modais, toasts e indicadores de carregamento.
 */
import { esc, isIncome } from '../utils/sanitize.js';

export const ModalView = {
    showToast(msg, type = 'info') {
        const t    = document.getElementById('toast');
        const tm   = document.getElementById('toast-message');
        const icon = document.getElementById('toast-icon');
        if (!t || !tm) return;
        tm.innerText = msg;
        if (icon) {
            icon.className = `w-2 h-2 rounded-full animate-pulse ${
                type === 'error'   ? 'bg-rose-500'    :
                type === 'success' ? 'bg-emerald-500' : 'bg-indigo-500'
            }`;
        }
        t.classList.remove('translate-y-32', 'opacity-0');
        clearTimeout(t._hideTimer);
        t._hideTimer = setTimeout(() => t.classList.add('translate-y-32', 'opacity-0'), 6000);
    },

    openConfirmModal({
        title        = 'Confirmar',
        message,
        htmlMessage,
        onConfirm,
        onCancel,
        confirmLabel = 'Sim, eliminar',
        confirmClass = 'w-full py-4 bg-rose-600 text-white font-bold rounded-2xl transition hover:bg-rose-700',
        extraButtons = []
    }) {
        const m       = document.getElementById('confirm-modal');
        const btns    = document.getElementById('modal-buttons');
        const titleEl = document.getElementById('modal-title');
        const msgEl   = document.getElementById('modal-message');
        if (!m || !btns) return;

        btns.innerHTML = '';
        if (titleEl) titleEl.innerText = title;
        if (msgEl) {
            if (htmlMessage !== undefined) {
                msgEl.innerHTML = htmlMessage;
            } else {
                msgEl.innerText = message ?? '';
            }
        }

        const b1     = document.createElement('button');
        b1.innerText = confirmLabel;
        b1.className = confirmClass;
        b1.onclick   = () => { onConfirm?.(); m.classList.add('hidden'); };
        btns.appendChild(b1);

        extraButtons.forEach(({ label, className, onClick }) => {
            const btn     = document.createElement('button');
            btn.innerText = label;
            btn.className = className;
            btn.onclick   = () => { onClick?.(); m.classList.add('hidden'); };
            btns.appendChild(btn);
        });

        const b2     = document.createElement('button');
        b2.innerText = 'Cancelar';
        b2.className = 'w-full py-4 bg-slate-100 font-bold rounded-2xl transition hover:bg-slate-200';
        b2.onclick   = () => { onCancel?.(); m.classList.add('hidden'); };
        btns.appendChild(b2);

        m.classList.remove('hidden');
    },

    /**
     * Abre modal de confirmação de itens (IA, CSV ou Open Finance).
     * Se os itens tiverem `isDuplicate`, exibe badge de alerta e checkbox desmarcado por defeito.
     * Devolve `Promise<boolean>` (compatível com chamadas existentes).
     */
    openAIConfirmModal(items) {
        return this.openImportConfirmModal(items).then(selected => Boolean(selected && selected.length > 0));
    },

    /**
     * Igual a openAIConfirmModal, mas devolve a lista filtrada de itens selecionados (ou null se cancelado).
     * @param {Array} items
     * @returns {Promise<Array|null>}
     */
    openImportConfirmModal(items) {
        return new Promise((resolve) => {
            const m    = document.getElementById('ai-confirm-modal');
            const list = document.getElementById('ai-confirm-list');
            if (!m || !list) { resolve(items); return; }

            const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

            list.innerHTML = items.map((i, idx) => `
                <label class="flex items-center justify-between p-3 ${i.isDuplicate ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50'} dark-card rounded-xl gap-3 cursor-pointer">
                    <input type="checkbox" data-import-idx="${idx}" ${i.isDuplicate ? '' : 'checked'} class="w-4 h-4 accent-indigo-600 shrink-0">
                    <div class="flex-1 min-w-0">
                        <div class="font-semibold text-sm text-slate-800 truncate">
                            ${esc(i.desc)}
                            ${i.isDuplicate ? '<span class="ml-1 text-[9px] font-bold uppercase px-1.5 py-0.5 bg-amber-200 text-amber-800 rounded">Possível duplicata</span>' : ''}
                        </div>
                        <div class="text-xs text-slate-400 mt-0.5">
                            ${esc(i.category)} · ${esc(i.method)}${i.bank ? ' · ' + esc(i.bank) : ''}${i.date ? ' · ' + esc(i.date) : ''}
                        </div>
                    </div>
                    <div class="font-bold text-sm shrink-0 ${isIncome(i) ? 'text-emerald-600' : 'text-slate-900'}">${fmt(i.amount)}</div>
                </label>
            `).join('');

            const okBtn     = document.getElementById('ai-confirm-ok');
            const cancelBtn = document.getElementById('ai-confirm-cancel');
            const cleanup   = () => m.classList.add('hidden');

            if (okBtn) {
                okBtn.onclick = () => {
                    const selected = [];
                    list.querySelectorAll('[data-import-idx]').forEach(chk => {
                        if (chk.checked) selected.push(items[parseInt(chk.dataset.importIdx, 10)]);
                    });
                    cleanup();
                    resolve(selected);
                };
            }
            if (cancelBtn) {
                cancelBtn.onclick = () => { cleanup(); resolve(null); };
            }

            m.classList.remove('hidden');
        });
    },

    openProfileModal(userName, pin) {
        const nameEl = document.getElementById('profile-name-input');
        const passEl = document.getElementById('profile-pass-input');
        if (nameEl) nameEl.value = userName || '';
        if (passEl) passEl.value = pin      || '';
        document.getElementById('profile-modal')?.classList.remove('hidden');
    },

    closeProfileModal() {
        document.getElementById('profile-modal')?.classList.add('hidden');
    },

    openImportModal() {
        document.getElementById('import-modal')?.classList.remove('hidden');
    },

    closeImportModal() {
        const modal  = document.getElementById('import-modal');
        if (modal) modal.classList.add('hidden');
        const textEl = document.getElementById('import-text');
        if (textEl) textEl.value = '';
    },

    openSummaryModal(content) {
        const contentEl = document.getElementById('summary-content');
        if (contentEl) contentEl.innerText = content;
        document.getElementById('summary-modal')?.classList.remove('hidden');
    },

    setImportLoading(loading) {
        const loader = document.getElementById('import-loader');
        const btn    = document.getElementById('import-process-btn');
        if (loader) loader.classList.toggle('hidden', !loading);
        if (btn)    btn.disabled = loading;
    },

    setAILoading(loading) {
        const loader = document.getElementById('ai-loader');
        const btn    = document.getElementById('ai-submit');
        if (loader) loader.classList.toggle('hidden', !loading);
        if (btn)    btn.disabled = loading;
    }
};
