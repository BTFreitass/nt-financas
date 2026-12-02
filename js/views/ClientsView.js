/**
 * ClientsView — renderização da tabela de clientes/fornecedores, modal de edição e extrato do cliente.
 */
import { esc, isIncome } from '../utils/sanitize.js';
import { DateUtils } from '../utils/DateUtils.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const TYPE_BADGE = {
    'Cliente':    'bg-blue-50 text-blue-600 border border-blue-100',
    'Fornecedor': 'bg-amber-50 text-amber-600 border border-amber-100',
    'Ambos':      'bg-purple-50 text-purple-600 border border-purple-100'
};

export const ClientsView = {
    render(clients, search = '', { onEdit, onDelete, onStatement } = {}) {
        const oldTbody = document.getElementById('clients-list');
        const countEl  = document.getElementById('clients-count');
        if (!oldTbody) return;

        const filtered = clients.filter(c =>
            (c.name || '').toLowerCase().includes(search) ||
            (c.docFormatted || '').toLowerCase().includes(search) ||
            (c.doc || '').includes(search)
        );

        if (countEl) countEl.innerText = `(${filtered.length})`;

        const tbody = oldTbody.cloneNode(false);
        oldTbody.parentNode.replaceChild(tbody, oldTbody);

        if (!filtered.length) {
            tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-slate-400 italic font-medium">Nenhum cliente/fornecedor encontrado.</td></tr>`;
            return;
        }

        filtered.sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach(c => {
            const badge = TYPE_BADGE[c.type] || 'bg-slate-100 text-slate-500';
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-slate-50/50 transition-all';
            tr.innerHTML = `
                <td class="px-6 py-5 font-bold text-slate-800">
                    <button data-action="statement-client" data-id="${esc(c.id)}" class="text-left hover:text-indigo-600 transition underline-offset-2 hover:underline" title="Ver extrato deste cliente">
                        ${esc(c.name)}
                    </button>
                </td>
                <td class="px-6 py-5 font-mono text-sm text-slate-600">
                    <span class="text-[10px] font-bold uppercase text-slate-400 mr-1">${esc(c.docType)}</span>${esc(c.docFormatted || c.doc)}
                </td>
                <td class="px-6 py-5 text-center">
                    <span class="px-3 py-1 rounded-full text-[10px] font-bold uppercase ${badge}">${esc(c.type)}</span>
                </td>
                <td class="px-6 py-5 text-slate-500 text-sm">${esc(c.email) || '—'}</td>
                <td class="px-6 py-5 text-slate-500 text-sm">${esc(c.phone) || '—'}</td>
                <td class="px-6 py-5 text-center">
                    <div class="flex items-center justify-center gap-3">
                        <button data-action="statement-client" data-id="${esc(c.id)}" class="text-slate-300 hover:text-emerald-500 transition-colors text-sm" title="Ver Extrato">📄</button>
                        <button data-action="edit-client" data-id="${esc(c.id)}" class="text-slate-300 hover:text-indigo-500 transition-colors" title="Editar">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                        </button>
                        <button data-action="delete-client" data-id="${esc(c.id)}" class="text-slate-300 hover:text-rose-500 transition-colors" title="Eliminar">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });

        tbody.addEventListener('click', (e) => {
            const stmtBtn   = e.target.closest('[data-action="statement-client"]');
            const editBtn   = e.target.closest('[data-action="edit-client"]');
            const deleteBtn = e.target.closest('[data-action="delete-client"]');
            if (stmtBtn   && onStatement) onStatement(stmtBtn.dataset.id);
            if (editBtn   && onEdit)      onEdit(editBtn.dataset.id);
            if (deleteBtn && onDelete)    onDelete(deleteBtn.dataset.id);
        });
    },

    /** Renderiza o extrato individual de um cliente no modal de confirmação */
    buildStatementHtml(client, transactions) {
        const list    = (transactions || []).filter(t => t.clientId === client.id);
        const totalIn = list.filter(isIncome).reduce((s, t) => s + t.amount, 0);
        const totalOut = list.filter(t => !isIncome(t)).reduce((s, t) => s + t.amount, 0);
        const pending = list.filter(t => !t.paid).reduce((s, t) => s + t.amount, 0);

        const rows = list.length
            ? list.slice(0, 20).map(t => `
                <div class="flex justify-between items-center py-2 border-b border-slate-100 text-xs">
                    <div class="min-w-0 pr-2">
                        <div class="font-semibold text-slate-700 truncate">${esc(t.desc)}</div>
                        <div class="text-[10px] text-slate-400">${esc(DateUtils.toBR(t.date || `${t.monthKey}-01`))} · ${t.paid ? 'Pago' : 'Pendente'}</div>
                    </div>
                    <span class="font-bold shrink-0 money-value ${isIncome(t) ? 'text-emerald-600' : 'text-rose-600'}">${isIncome(t) ? '+' : '-'}${fmt(t.amount)}</span>
                </div>`).join('')
            : `<p class="text-xs text-slate-400 italic text-center py-4">Nenhuma transação vinculada a este cliente.</p>`;

        return `
            <div class="text-left space-y-3">
                <div class="text-xs text-slate-400">${esc(client.docFormatted || client.doc)} · ${esc(client.type)}</div>
                <div class="grid grid-cols-3 gap-2 text-center">
                    <div class="p-2.5 bg-emerald-50 rounded-xl"><div class="text-[9px] uppercase font-bold text-emerald-600">Recebido</div><div class="text-xs font-bold text-emerald-700 money-value">${fmt(totalIn)}</div></div>
                    <div class="p-2.5 bg-rose-50 rounded-xl"><div class="text-[9px] uppercase font-bold text-rose-600">Pago</div><div class="text-xs font-bold text-rose-700 money-value">${fmt(totalOut)}</div></div>
                    <div class="p-2.5 bg-amber-50 rounded-xl"><div class="text-[9px] uppercase font-bold text-amber-600">Pendente</div><div class="text-xs font-bold text-amber-700 money-value">${fmt(pending)}</div></div>
                </div>
                <div class="max-h-60 overflow-y-auto pr-1">${rows}</div>
            </div>
        `;
    },

    openEditModal(client) {
        const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
        set('edit-client-name', client.name || '');
        set('edit-client-doc', client.docFormatted || client.doc || '');
        set('edit-client-type', client.type || 'Cliente');
        set('edit-client-email', client.email || '');
        set('edit-client-phone', client.phone || '');
        document.getElementById('client-modal')?.classList.remove('hidden');
    },

    closeEditModal() {
        document.getElementById('client-modal')?.classList.add('hidden');
    }
};
