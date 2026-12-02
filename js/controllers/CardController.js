/**
 * CardController — gere cartões bancários com datas de fatura, limite/uso,
 * pagamento de fatura em lote e notificações automáticas.
 */
import { CardModel, effectiveDay } from '../models/CardModel.js';
import { TransactionModel } from '../models/TransactionModel.js';
import { DateUtils } from '../utils/DateUtils.js';
import { esc, isExpense } from '../utils/sanitize.js';
import { state } from '../state.js';
import { ModalView } from '../views/ModalView.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export class CardController {
    constructor({ getSelectedMonth } = {}) {
        this.getSelectedMonth = getSelectedMonth || (() => DateUtils.currentMonth());
        this._notifInterval   = null;
    }

    init() {
        document.getElementById('btn-add-card')?.addEventListener('click', () => this._addCard());
        document.getElementById('btn-enable-notifications')?.addEventListener('click', () => this.requestNotificationPermission());
        document.getElementById('btn-open-cards-modal')?.addEventListener('click', () => this.openCardsModal());
        document.getElementById('btn-close-cards-modal')?.addEventListener('click', () => this.closeCardsModal());
        this.syncNotificationBtn();
    }

    async loadCards(uid) {
        state.cards = await CardModel.getCards(uid);
        this.renderCards();
        this._scheduleNotificationCheck();
    }

    openCardsModal() {
        this.renderCards();
        document.getElementById('cards-modal')?.classList.remove('hidden');
    }

    closeCardsModal() {
        document.getElementById('cards-modal')?.classList.add('hidden');
    }

    _addCard() {
        const bankName   = document.getElementById('card-bank-name')?.value?.trim();
        const closingDay = parseInt(document.getElementById('card-closing-day')?.value, 10);
        const dueDay     = parseInt(document.getElementById('card-due-day')?.value, 10);
        const limit      = parseFloat(document.getElementById('card-limit')?.value) || 0;

        if (!bankName || !closingDay || !dueDay) {
            ModalView.showToast('Preenche nome do banco, dia de fechamento e dia de vencimento.', 'error');
            return;
        }
        if (closingDay < 1 || closingDay > 31 || dueDay < 1 || dueDay > 31) {
            ModalView.showToast('Dia inválido — deve estar entre 1 e 31.', 'error');
            return;
        }
        if (state.cards.some(c => c.bankName.toLowerCase() === bankName.toLowerCase())) {
            ModalView.showToast('Já existe um cartão com esse nome.', 'error');
            return;
        }

        state.cards = [...state.cards, { bankName, closingDay, dueDay, limit }];
        this._persist();
        this.renderCards();

        ['card-bank-name', 'card-closing-day', 'card-due-day', 'card-limit'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        ModalView.showToast(`Cartão ${bankName} adicionado.`, 'success');
    }

    _removeCard(index) {
        const name  = state.cards[index]?.bankName || '';
        state.cards = state.cards.filter((_, i) => i !== index);
        this._persist();
        this.renderCards();
        ModalView.showToast(`Cartão ${name} removido.`);
    }

    async _payInvoice(bankName) {
        const uid      = state.currentUser?.uid;
        if (!uid) return;
        const monthKey = this.getSelectedMonth();
        const spaceId  = (state.viewMode === 'shared' && state.sharedSpaceId) ? state.sharedSpaceId : null;
        const unpaid   = state.transactions.filter(
            t => t.monthKey === monthKey && t.method === 'Cartão' && isExpense(t) && !t.paid &&
                 (t.bank || '').toLowerCase() === bankName.toLowerCase()
        );
        if (!unpaid.length) {
            ModalView.showToast(`Sem compras pendentes no ${bankName} neste mês.`);
            return;
        }
        const total = unpaid.reduce((s, t) => s + t.amount, 0);
        ModalView.openConfirmModal({
            title:        `Pagar Fatura — ${bankName}`,
            message:      `Marcar ${unpaid.length} compra(s) (${fmt(total)}) de ${DateUtils.monthKeyToLabel(monthKey)} como pagas?`,
            confirmLabel: 'Confirmar Pagamento',
            confirmClass: 'w-full py-4 bg-emerald-600 text-white font-bold rounded-2xl transition hover:bg-emerald-700',
            onConfirm: async () => {
                await TransactionModel.bulkSetPaid(uid, unpaid.map(t => t.id), true, spaceId);
                ModalView.showToast(`Fatura do ${bankName} paga (${fmt(total)})!`, 'success');
            }
        });
    }

    async _persist() {
        const uid = state.currentUser?.uid;
        if (uid) await CardModel.saveCards(uid, state.cards);
    }

    /** Renderiza cartões tanto no modal quanto no painel de Planejamento + datalist de bancos */
    renderCards() {
        this._refreshBankDatalist();
        const targets = [
            document.getElementById('cards-list'),
            document.getElementById('planning-cards-list')
        ].filter(Boolean);

        const now      = new Date();
        const y        = now.getFullYear();
        const m        = now.getMonth();
        const monthKey = this.getSelectedMonth();

        targets.forEach(container => {
            if (!state.cards.length) {
                container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-2">Sem cartões cadastrados.</p>`;
                return;
            }

            container.innerHTML = state.cards.map((card, i) => {
                const closing = effectiveDay(y, m, card.closingDay);
                const due     = effectiveDay(y, m, card.dueDay);

                const monthTx = state.transactions.filter(
                    t => t.monthKey === monthKey && t.method === 'Cartão' && isExpense(t) &&
                         (t.bank || '').toLowerCase() === (card.bankName || '').toLowerCase()
                );
                const invoiceTotal = monthTx.reduce((s, t) => s + t.amount, 0);
                const unpaidTotal  = monthTx.filter(t => !t.paid).reduce((s, t) => s + t.amount, 0);
                const limit        = parseFloat(card.limit) || 0;
                const usedPct      = limit > 0 ? Math.min(100, (invoiceTotal / limit) * 100) : 0;

                return `
                    <div class="bg-slate-50 rounded-2xl px-4 py-3 mb-2">
                        <div class="flex items-center justify-between gap-2">
                            <div class="min-w-0">
                                <span class="text-sm font-bold text-slate-800">💳 ${esc(card.bankName)}</span>
                                <div class="flex gap-3 mt-0.5 flex-wrap text-[10px] text-slate-400">
                                    <span>Fecha: <strong class="text-slate-600">dia ${closing.day}</strong> (${closing.weekday})</span>
                                    <span>Vence: <strong class="text-slate-600">dia ${due.day}</strong> (${due.weekday})</span>
                                </div>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                <div class="text-right">
                                    <div class="text-xs font-bold text-rose-600 money-value">${fmt(invoiceTotal)}</div>
                                    ${unpaidTotal > 0
                                        ? `<button data-card-pay="${esc(card.bankName)}" class="text-[10px] font-bold text-emerald-600 hover:underline">Pagar fatura</button>`
                                        : `<span class="text-[9px] text-emerald-600 font-bold">Em dia</span>`}
                                </div>
                                <button data-card-remove="${i}" class="text-slate-300 hover:text-rose-500 transition-colors text-sm font-bold px-1">✕</button>
                            </div>
                        </div>
                        ${limit > 0 ? `
                            <div class="mt-2">
                                <div class="flex justify-between text-[10px] text-slate-400 mb-0.5">
                                    <span>Limite usado: ${usedPct.toFixed(0)}%</span>
                                    <span class="money-value">Disponível: ${fmt(Math.max(0, limit - invoiceTotal))}</span>
                                </div>
                                <div class="w-full bg-slate-200 rounded-full h-1.5">
                                    <div class="${usedPct >= 90 ? 'bg-rose-500' : usedPct >= 70 ? 'bg-amber-400' : 'bg-indigo-500'} h-1.5 rounded-full" style="width:${usedPct}%"></div>
                                </div>
                            </div>` : ''}
                    </div>`;
            }).join('');

            container.querySelectorAll('[data-card-remove]').forEach(btn => {
                btn.addEventListener('click', () => this._removeCard(parseInt(btn.dataset.cardRemove, 10)));
            });
            container.querySelectorAll('[data-card-pay]').forEach(btn => {
                btn.addEventListener('click', () => this._payInvoice(btn.dataset.cardPay));
            });
        });
    }

    _refreshBankDatalist() {
        const dl = document.getElementById('cards-datalist');
        if (!dl) return;
        dl.innerHTML = state.cards.map(c => `<option value="${esc(c.bankName)}"></option>`).join('');
    }

    _scheduleNotificationCheck() {
        this._checkNotifications();
        if (this._notifInterval) clearInterval(this._notifInterval);
        this._notifInterval = setInterval(() => this._checkNotifications(), 60 * 60 * 1000);
    }

    _checkNotifications() {
        if (!state.cards.length) return;
        if (!('Notification' in window) || Notification.permission !== 'granted') return;

        const now         = new Date();
        const today       = now.getDate();
        const monthKey    = DateUtils.currentMonth();
        const tomorrow    = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        const tomorrowDay = tomorrow.getDate();

        state.cards.forEach(card => {
            const keyClose = `notif_close_${card.bankName}_${monthKey}`;
            const keyDue   = `notif_due_${card.bankName}_${monthKey}`;
            const effClose = effectiveDay(now.getFullYear(), now.getMonth(), card.closingDay);
            const effDue   = effectiveDay(now.getFullYear(), now.getMonth(), card.dueDay);

            if (today === effClose.day && !localStorage.getItem(keyClose)) {
                new Notification('NT Finanças — Fatura fechando hoje!', {
                    body: `A fatura do ${card.bankName} fecha hoje (dia ${effClose.day}).`,
                    icon: '/NT.svg'
                });
                localStorage.setItem(keyClose, '1');
            }
            if (tomorrowDay === effDue.day && !localStorage.getItem(keyDue)) {
                new Notification('NT Finanças — Fatura vence amanhã!', {
                    body: `A fatura do ${card.bankName} vence amanhã (dia ${effDue.day}).`,
                    icon: '/NT.svg'
                });
                localStorage.setItem(keyDue, '1');
            }
        });
    }

    async requestNotificationPermission() {
        if (!('Notification' in window)) {
            ModalView.showToast('Notificações não suportadas neste browser.', 'error');
            return;
        }
        const perm = await Notification.requestPermission();
        this.syncNotificationBtn();
        if (perm === 'granted') {
            ModalView.showToast('Notificações activadas!', 'success');
            this._checkNotifications();
        } else {
            ModalView.showToast('Permissão negada. Activa nas definições do browser.', 'error');
        }
    }

    syncNotificationBtn() {
        const btn = document.getElementById('btn-enable-notifications');
        if (!btn || !('Notification' in window)) return;
        if (Notification.permission === 'granted') {
            btn.innerHTML = '🔔 Notificações Activas';
            btn.disabled  = true;
            btn.className = 'w-full py-3 bg-emerald-50 text-emerald-700 font-bold rounded-2xl border border-emerald-200 text-xs';
        } else {
            btn.innerHTML = '🔕 Activar Notificações de Faturas';
            btn.disabled  = false;
            btn.className = 'w-full py-3 bg-indigo-50 text-indigo-600 font-bold rounded-2xl border border-indigo-200 hover:bg-indigo-100 transition text-xs';
        }
    }
}
