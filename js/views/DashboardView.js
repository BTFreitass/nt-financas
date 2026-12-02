/**
 * DashboardView — renderização segura (XSS-escaped) do painel principal:
 * cards, tabela com seleção em lote, gráficos (Chart.js npm), metas, modo privacidade e split partilhado.
 */
import Chart from 'chart.js/auto';
import { esc, isIncome, isExpense, isTransfer } from '../utils/sanitize.js';
import { state } from '../state.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const fmtDate = (iso) => {
    if (!iso) return '—';
    const [, m, d] = iso.slice(0, 10).split('-');
    return d && m ? `${d}/${m}` : '—';
};

const getTransDate = (t) =>
    t.date
    || (t.createdAt ? t.createdAt.slice(0, 10) : null)
    || (t.monthKey ? `${t.monthKey}-01` : '1970-01-01');

export const DashboardView = {
    updateCards({ balance, income, cardDebt, pending, finalBalance }) {
        const set = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
        set('total-balance', fmt(balance));
        set('total-income', fmt(income));
        set('total-card', fmt(cardDebt));
        set('total-pending', fmt(pending));

        const elEst = document.getElementById('total-estimated-final');
        if (elEst) {
            elEst.innerText = fmt(finalBalance);
            elEst.className = `text-xl font-bold money-value ${finalBalance < 0 ? 'text-rose-300' : 'text-white'}`;
        }
    },

    renderTransactionList(list, { onTogglePaid, onDelete, onEdit, onSelectionChange, selectedIds = new Set() }, sortBy = 'newest') {
        const oldTbody = document.getElementById('transaction-list');
        if (!oldTbody) return;

        const tbody = oldTbody.cloneNode(false);
        oldTbody.parentNode.replaceChild(tbody, oldTbody);

        if (!list.length) {
            tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center text-slate-400 italic font-medium">Sem movimentos este mês.</td></tr>`;
            return;
        }

        const sorted = [...list];
        if      (sortBy === 'presorted') { /* já ordenado */ }
        else if (sortBy === 'oldest')  sorted.sort((a, b) => getTransDate(a).localeCompare(getTransDate(b)));
        else if (sortBy === 'highest') sorted.sort((a, b) => b.amount - a.amount);
        else if (sortBy === 'lowest')  sorted.sort((a, b) => a.amount - b.amount);
        else                           sorted.sort((a, b) => getTransDate(b).localeCompare(getTransDate(a)));

        const isShared = state.viewMode === 'shared';
        const accMap   = new Map((state.accounts || []).map(a => [a.id, a.name]));

        tbody.innerHTML = '';
        sorted.forEach(t => {
            const inc      = isIncome(t);
            const transfer = isTransfer(t);
            const tDate    = getTransDate(t);
            const checked  = selectedIds.has(t.id) ? 'checked' : '';
            const author   = isShared && t.creator && state.sharedMemberNames?.[t.creator]
                ? state.sharedMemberNames[t.creator].split(' ')[0]
                : '';
            const accName  = t.accountId ? accMap.get(t.accountId) : '';

            const tr     = document.createElement('tr');
            tr.className = `transition-all ${inc ? 'income-row' : (t.paid ? 'paid-row' : 'hover:bg-slate-50/50')}`;
            tr.innerHTML = `
                <td class="px-3 sm:px-6 py-4 sm:py-5">
                    <div class="flex items-center gap-2">
                        <input type="checkbox" data-select-tx="${esc(t.id)}" ${checked}
                            class="w-4 h-4 accent-indigo-600 rounded cursor-pointer" title="Selecionar para ação em lote">
                        <button data-action="toggle-paid" data-id="${esc(t.id)}"
                            title="${t.paid ? 'Marcar como pendente' : 'Marcar como pago'}"
                            class="w-6 h-6 rounded-full border-2 ${t.paid ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-200'} flex items-center justify-center transition-all hover:scale-110 shrink-0">
                            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4"><polyline points="20 6 9 17 4 12"/></svg>
                        </button>
                    </div>
                </td>
                <td class="px-4 sm:px-6 py-4 sm:py-5">
                    <div class="text-sm font-bold ${(!inc && !transfer && t.paid) ? 'text-slate-400 line-through' : 'text-slate-800'}">
                        ${transfer ? '⇄ ' : ''}${esc(t.desc)}
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5 mt-1">
                        <span class="bank-badge">${esc(t.category || 'Outros')}</span>
                        ${t.bank ? `<span class="bank-badge bg-indigo-50 text-indigo-600">${esc(t.bank)}</span>` : ''}
                        ${accName ? `<span class="bank-badge bg-emerald-50 text-emerald-700">🏦 ${esc(accName)}</span>` : ''}
                        ${t.place ? `<span class="bank-badge bg-slate-100 text-slate-500">📍 ${esc(t.place)}</span>` : ''}
                        ${t.clientId ? `<span class="bank-badge bg-indigo-50 text-indigo-500">Cliente</span>` : ''}
                        ${author ? `<span class="bank-badge bg-violet-50 text-violet-600">👤 ${esc(author)}</span>` : ''}
                        ${t.receiptUrl ? `<a href="${esc(t.receiptUrl)}" target="_blank" rel="noopener noreferrer" class="bank-badge bg-amber-50 text-amber-700 hover:underline">📎 Comprovante</a>` : ''}
                    </div>
                </td>
                <td class="hidden md:table-cell px-4 py-5 text-center text-xs font-semibold text-slate-500">${esc(fmtDate(tDate))}</td>
                <td class="hidden sm:table-cell px-4 py-5 text-center uppercase text-[10px] font-bold text-slate-500">${esc(t.method)}</td>
                <td class="px-4 sm:px-6 py-4 sm:py-5 text-right font-bold money-value ${inc ? 'text-emerald-600' : transfer ? 'text-indigo-600' : 'text-slate-900'}">
                    ${inc ? '+' : transfer ? '⇄' : ''} ${fmt(t.amount)}
                </td>
                <td class="px-4 sm:px-6 py-4 sm:py-5 text-center">
                    <div class="flex items-center justify-center gap-2 sm:gap-3">
                        <button data-action="edit-transaction" data-id="${esc(t.id)}" title="Editar"
                            class="text-slate-300 hover:text-indigo-500 transition-colors">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                        </button>
                        <button data-action="delete-transaction" data-id="${esc(t.id)}" title="Eliminar"
                            class="text-slate-300 hover:text-rose-500 transition-colors">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });

        tbody.addEventListener('click', (e) => {
            const toggleBtn = e.target.closest('[data-action="toggle-paid"]');
            const deleteBtn = e.target.closest('[data-action="delete-transaction"]');
            const editBtn   = e.target.closest('[data-action="edit-transaction"]');
            if (toggleBtn && onTogglePaid) onTogglePaid(toggleBtn.dataset.id);
            if (deleteBtn && onDelete)     onDelete(deleteBtn.dataset.id);
            if (editBtn   && onEdit)       onEdit(editBtn.dataset.id);
        });

        tbody.addEventListener('change', (e) => {
            const chk = e.target.closest('[data-select-tx]');
            if (chk && onSelectionChange) {
                onSelectionChange(chk.dataset.selectTx, chk.checked);
            }
        });
    },

    initChart(canvas) {
        const ctx = canvas.getContext('2d');
        return new Chart(ctx, {
            type: 'bar',
            data: { labels: [], datasets: [{ label: 'Cartão R$', data: [], backgroundColor: '#6366f1', borderRadius: 12 }] },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, grid: { display: false } }, x: { grid: { display: false } } }
            }
        });
    },

    initPieChart(canvas) {
        const ctx = canvas.getContext('2d');
        return new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: [],
                datasets: [{
                    data: [],
                    backgroundColor: ['#6366f1','#f43f5e','#f59e0b','#10b981','#3b82f6','#8b5cf6','#ec4899','#14b8a6','#f97316'],
                    borderWidth: 2,
                    borderColor: '#ffffff'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { font: { size: 10 }, padding: 8 } } },
                cutout: '60%'
            }
        });
    },

    updateChart(chart, monthOptions, transactions, currentMonthKey) {
        if (!chart) return;
        const months = monthOptions.filter(v => v >= currentMonthKey).slice(0, 6);
        const vals   = months.map(m =>
            transactions.filter(t => t.monthKey === m && t.method === 'Cartão' && isExpense(t)).reduce((a, b) => a + b.amount, 0)
        );
        chart.data.labels           = months.map(m => m.split('-')[1] + '/' + m.split('-')[0].slice(2));
        chart.data.datasets[0].data = vals;
        chart.update();
    },

    updatePieChart(pieChart, transactions) {
        if (!pieChart) return;
        const expenses = transactions.filter(isExpense);
        const cats     = {};
        expenses.forEach(t => { cats[t.category] = (cats[t.category] || 0) + t.amount; });
        const sorted = Object.entries(cats).sort((a, b) => b[1] - a[1]);
        pieChart.data.labels           = sorted.map(([k]) => k);
        pieChart.data.datasets[0].data = sorted.map(([, v]) => v);
        pieChart.update();
    },

    renderBudgetBars(transactions, budgets) {
        const container = document.getElementById('budget-bars');
        if (!container) return;
        if (!budgets || !Object.keys(budgets).length) {
            container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-2">Sem metas. Adiciona uma abaixo.</p>`;
            return;
        }

        const cats = {};
        transactions.filter(isExpense).forEach(t => {
            cats[t.category] = (cats[t.category] || 0) + t.amount;
        });

        container.innerHTML = Object.entries(budgets).map(([cat, meta]) => {
            const gasto = cats[cat] || 0;
            const pct   = Math.min((gasto / meta) * 100, 100);
            const color = pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-500';
            return `
                <div class="mb-3">
                    <div class="flex justify-between text-xs font-semibold mb-1">
                        <span class="text-slate-600">${esc(cat)}</span>
                        <span class="money-value ${pct >= 100 ? 'text-rose-600' : pct >= 80 ? 'text-amber-600' : 'text-emerald-600'}">
                            ${fmt(gasto)} / ${fmt(meta)}
                        </span>
                    </div>
                    <div class="w-full bg-slate-100 rounded-full h-2.5">
                        <div class="${color} h-2.5 rounded-full transition-all duration-500" style="width: ${pct}%"></div>
                    </div>
                </div>
            `;
        }).join('');
    },

    /** Renderiza resumo de divisão (Split) no modo partilhado */
    renderSharedSplit(transactions) {
        const box = document.getElementById('shared-split-banner');
        if (!box) return;
        if (state.viewMode !== 'shared') {
            box.classList.add('hidden');
            return;
        }
        const memberIds = Object.keys(state.sharedMemberNames || {});
        if (memberIds.length < 2) {
            box.classList.add('hidden');
            return;
        }

        const [uidA, uidB] = memberIds;
        const nameA = (state.sharedMemberNames[uidA] || 'Membro 1').split(' ')[0];
        const nameB = (state.sharedMemberNames[uidB] || 'Membro 2').split(' ')[0];

        const expenses = (transactions || []).filter(isExpense);
        const paidA    = expenses.filter(t => t.creator === uidA).reduce((s, t) => s + t.amount, 0);
        const paidB    = expenses.filter(t => t.creator === uidB).reduce((s, t) => s + t.amount, 0);
        const total    = paidA + paidB;
        if (total <= 0) {
            box.classList.add('hidden');
            return;
        }

        const half = total / 2;
        const diff = paidA - half;
        const settleText = Math.abs(diff) < 0.01
            ? 'Contas empatadas este mês!'
            : diff > 0
                ? `${esc(nameB)} deve ${fmt(diff)} para ${esc(nameA)}`
                : `${esc(nameA)} deve ${fmt(-diff)} para ${esc(nameB)}`;

        box.classList.remove('hidden');
        box.innerHTML = `
            <div class="flex items-center justify-between flex-wrap gap-2 text-xs">
                <div class="flex items-center gap-3">
                    <span class="font-bold text-violet-700">🤝 Divisão 50/50:</span>
                    <span class="text-slate-600 money-value">${esc(nameA)}: <strong>${fmt(paidA)}</strong></span>
                    <span class="text-slate-600 money-value">${esc(nameB)}: <strong>${fmt(paidB)}</strong></span>
                </div>
                <span class="px-3 py-1 bg-violet-100 text-violet-800 rounded-xl font-bold money-value">${settleText}</span>
            </div>
        `;
    },

    setMonthDisplay(text) {
        const el = document.getElementById('display-month');
        if (el) el.innerText = text;
    },

    generateSummary(transactions, monthLabel) {
        const income   = transactions.filter(isIncome).reduce((a, b) => a + b.amount, 0);
        const expenses = transactions.filter(isExpense).reduce((a, b) => a + b.amount, 0);
        const categories = {};
        transactions.filter(isExpense).forEach(t => {
            categories[t.category] = (categories[t.category] || 0) + t.amount;
        });

        let summary  = `📊 RESUMO FINANCEIRO - ${monthLabel.toUpperCase()}\n`;
        summary += `${'─'.repeat(35)}\n\n`;
        summary += `💰 RECEITAS:   ${fmt(income)}\n`;
        summary += `💸 DESPESAS:   ${fmt(expenses)}\n`;
        summary += `📈 SALDO:      ${fmt(income - expenses)}\n\n`;
        summary += `📂 POR CATEGORIA:\n`;
        Object.entries(categories).sort((a, b) => b[1] - a[1]).forEach(([cat, val]) => {
            summary += `  • ${cat}: ${fmt(val)}\n`;
        });
        return summary;
    },

    setAIStatus(online) {
        const syncInd = document.getElementById('sync-indicator');
        const syncTxt = document.getElementById('sync-status-text');
        if (!syncInd || !syncTxt) return;

        if (online) {
            syncInd.className = 'w-2 h-2 bg-emerald-500 rounded-full animate-pulse';
            syncTxt.innerText = 'Gemini Online';
            syncTxt.parentElement.className = 'flex items-center gap-2 text-[10px] font-bold text-emerald-500 uppercase bg-emerald-50 px-3 py-1.5 rounded-full border border-emerald-100';
        } else {
            syncInd.className = 'w-2 h-2 bg-rose-500 rounded-full';
            syncTxt.innerText = 'Gemini Offline';
            syncTxt.parentElement.className = 'flex items-center gap-2 text-[10px] font-bold text-rose-500 uppercase bg-rose-50 px-3 py-1.5 rounded-full border border-rose-100';
        }
    },

    updateViewModeUI(mode) {
        const badge = document.getElementById('view-mode-badge');
        if (badge) {
            badge.innerText = mode === 'shared' ? '🤝 Partilhado' : '👤 Pessoal';
            badge.className = `text-[10px] font-bold px-3 py-1 rounded-full border ${mode === 'shared' ? 'bg-violet-50 text-violet-600 border-violet-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`;
        }

        const membersBadge = document.getElementById('shared-members-badge');
        if (!membersBadge) return;

        if (mode !== 'shared') {
            state.sharedMemberNames = {};
            membersBadge.classList.add('hidden');
            membersBadge.classList.remove('flex');
            document.getElementById('shared-split-banner')?.classList.add('hidden');
            return;
        }

        import('../models/SharedSpaceModel.js').then(async ({ SharedSpaceModel }) => {
            if (!state.sharedSpaceId) return;
            const space = await SharedSpaceModel.get(state.sharedSpaceId).catch(() => null);
            if (!space) return;
            state.sharedMemberNames = space.memberNames || {};
            const names = Object.values(state.sharedMemberNames);
            const label = names.map(n => esc(n.split(' ')[0])).join(' &amp; ');
            membersBadge.innerHTML = `👥 ${names.length} · ${label}`;
            membersBadge.classList.remove('hidden');
            membersBadge.classList.add('flex');
        }).catch(() => {});
    }
};
