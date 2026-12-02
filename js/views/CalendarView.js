/**
 * CalendarView — Calendário Financeiro mensal de vencimentos (faturas, assinaturas, empréstimos e boletos pendentes)
 * + resumo de contas vencendo nos próximos 7 dias.
 */
import { DateUtils } from '../utils/DateUtils.js';
import { effectiveDay } from '../models/CardModel.js';
import { LoanModel } from '../models/LoanModel.js';
import { esc, isExpense } from '../utils/sanitize.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Coleta todos os eventos financeiros de um mês (YYYY-MM) */
export function buildMonthCalendarEvents(monthKey, { cards = [], subscriptions = [], loans = [], transactions = [] }) {
    const [year, month] = monthKey.split('-').map(Number);
    const events = []; // { day, date, title, amount, kind, paid }

    // 1. Vencimentos de faturas de cartão
    cards.forEach(c => {
        const eff = effectiveDay(year, month - 1, c.dueDay);
        if (eff.month === month - 1) {
            const invoiceAmt = transactions
                .filter(t => t.monthKey === monthKey && t.method === 'Cartão' && isExpense(t) &&
                    (t.bank || '').toLowerCase() === (c.bankName || '').toLowerCase())
                .reduce((s, t) => s + t.amount, 0);
            events.push({
                day:    eff.day,
                date:   DateUtils.dateForDay(monthKey, eff.day),
                title:  `Fatura ${c.bankName}`,
                amount: invoiceAmt,
                kind:   'card',
                paid:   false
            });
        }
    });

    // 2. Assinaturas activas
    subscriptions.filter(s => s.active).forEach(s => {
        const date = DateUtils.dateForDay(monthKey, s.dayOfMonth || 1);
        const day  = parseInt(date.slice(8, 10), 10);
        events.push({
            day,
            date,
            title:  `Assinatura: ${s.desc}`,
            amount: s.amount || 0,
            kind:   'sub',
            paid:   false
        });
    });

    // 3. Empréstimos com dia de pagamento ou vencimento no mês
    loans.forEach(l => {
        const isPaid = (l.paidMonths || []).includes(monthKey);
        const total  = LoanModel.calcTotal(l.amount, l.interestRate, l.startDate, l.dueDate, {
            interestType: l.interestType || 'simple',
            installments: l.installments || 1
        });
        const instVal = total / (l.installments || 1);
        let day = l.paymentDay;
        if (!day && l.dueDate && l.dueDate.startsWith(monthKey)) {
            day = parseInt(l.dueDate.slice(8, 10), 10);
        }
        if (day) {
            const date = DateUtils.dateForDay(monthKey, day);
            events.push({
                day:    parseInt(date.slice(8, 10), 10),
                date,
                title:  `${l.direction === 'borrowed' ? 'Pagar' : 'Receber'}: ${l.debtor}`,
                amount: instVal,
                kind:   'loan',
                paid:   isPaid
            });
        }
    });

    // 4. Despesas pendentes (boletos/outros) no mês
    transactions
        .filter(t => t.monthKey === monthKey && isExpense(t) && !t.paid && !t.subscriptionId && t.method !== 'Cartão')
        .forEach(t => {
            const date = t.date || `${monthKey}-01`;
            events.push({
                day:    parseInt(date.slice(8, 10), 10) || 1,
                date,
                title:  t.desc,
                amount: t.amount || 0,
                kind:   'bill',
                paid:   false
            });
        });

    return events.sort((a, b) => a.day - b.day);
}

const KIND_STYLE = {
    card: 'bg-rose-100 text-rose-700',
    sub:  'bg-indigo-100 text-indigo-700',
    loan: 'bg-amber-100 text-amber-800',
    bill: 'bg-slate-200 text-slate-700'
};

export const CalendarView = {
    render(monthKey, data) {
        const container = document.getElementById('calendar-grid');
        const upcoming  = document.getElementById('calendar-upcoming');
        if (!container) return;

        const events = buildMonthCalendarEvents(monthKey, data);
        const today  = DateUtils.today();

        // Alertas próximos 7 dias
        if (upcoming) {
            const soon = events.filter(ev => {
                if (ev.paid) return false;
                const diff = DateUtils.daysBetween(today, ev.date);
                return diff >= 0 && diff <= 7;
            });
            upcoming.innerHTML = soon.length
                ? soon.map(ev => {
                    const diff = DateUtils.daysBetween(today, ev.date);
                    const when = diff === 0 ? 'Hoje' : diff === 1 ? 'Amanhã' : `em ${diff} dias`;
                    return `
                        <div class="flex items-center justify-between p-2.5 bg-amber-50 border border-amber-100 rounded-xl text-xs">
                            <div>
                                <span class="font-bold text-slate-800">${esc(ev.title)}</span>
                                <span class="text-[10px] text-amber-700 font-bold ml-2">${when} (${DateUtils.toShortBR(ev.date)})</span>
                            </div>
                            <span class="font-bold text-slate-700 money-value">${ev.amount > 0 ? fmt(ev.amount) : '—'}</span>
                        </div>`;
                }).join('')
                : `<p class="text-xs text-slate-400 italic">Nenhum vencimento pendente nos próximos 7 dias.</p>`;
        }

        // Grade do calendário
        const [year, month] = monthKey.split('-').map(Number);
        const firstDow = new Date(year, month - 1, 1).getDay();
        const daysInMo = DateUtils.lastDayOfMonth(monthKey);
        const byDay    = {};
        events.forEach(ev => { (byDay[ev.day] ||= []).push(ev); });

        const headers = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
            .map(d => `<div class="text-[10px] font-bold text-slate-400 uppercase text-center py-1">${d}</div>`)
            .join('');

        let cells = '';
        for (let i = 0; i < firstDow; i++) {
            cells += `<div class="min-h-[72px] rounded-xl bg-slate-50/40"></div>`;
        }
        for (let d = 1; d <= daysInMo; d++) {
            const iso     = DateUtils.dateForDay(monthKey, d);
            const isToday = iso === today;
            const dayEvs  = byDay[d] || [];
            cells += `
                <div class="min-h-[72px] p-1.5 rounded-xl border ${isToday ? 'border-indigo-400 bg-indigo-50/40' : 'border-slate-100 bg-slate-50/60'} flex flex-col gap-1">
                    <div class="text-[10px] font-bold ${isToday ? 'text-indigo-600' : 'text-slate-500'}">${d}</div>
                    ${dayEvs.slice(0, 3).map(ev => `
                        <div class="text-[9px] font-semibold px-1.5 py-0.5 rounded truncate ${ev.paid ? 'bg-emerald-100 text-emerald-700 line-through' : KIND_STYLE[ev.kind]}"
                             title="${esc(ev.title)}${ev.amount > 0 ? ' — ' + fmt(ev.amount) : ''}">
                            ${esc(ev.title)}
                        </div>`).join('')}
                    ${dayEvs.length > 3 ? `<div class="text-[9px] text-slate-400 font-bold">+${dayEvs.length - 3}</div>` : ''}
                </div>`;
        }

        container.innerHTML = `<div class="grid grid-cols-7 gap-1.5">${headers}${cells}</div>`;
    }
};
