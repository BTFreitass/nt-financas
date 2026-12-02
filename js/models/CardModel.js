/**
 * CardModel — persistência de cartões bancários no Firestore e utilitários de ciclo de fatura.
 * Path: artifacts/{APP_ID}/users/{uid}/settings/cards
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import { doc, getDoc, setDoc } from 'firebase/firestore';

const getRef = (uid) => doc(db, 'artifacts', APP_ID, 'users', uid, 'settings', 'cards');

/**
 * Calcula o dia efectivo de fechamento/vencimento para um mês específico.
 * Se cair em sábado (6) ou domingo (0), prorroga para segunda-feira.
 */
export function effectiveDay(year, month, configDay) {
    const lastDay = new Date(year, month + 1, 0).getDate();
    const clamped = Math.min(configDay, lastDay);
    const d       = new Date(year, month, clamped);

    const wd = d.getDay();
    if (wd === 6) d.setDate(d.getDate() + 2);
    if (wd === 0) d.setDate(d.getDate() + 1);

    const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    return {
        day:       d.getDate(),
        month:     d.getMonth(),
        year:      d.getFullYear(),
        postponed: d.getDate() !== clamped || d.getMonth() !== month,
        weekday:   DAYS[d.getDay()]
    };
}

/**
 * Calcula em qual mês de fatura (YYYY-MM) cai uma compra feita em `purchaseDateISO`
 * dado o `closingDay` do cartão.
 * Se o dia da compra for >= closingDay, a compra cai na fatura do mês seguinte.
 * @param {string} purchaseDateISO - YYYY-MM-DD
 * @param {number} closingDay - 1..31
 * @returns {string} YYYY-MM
 */
export function calcBillingMonth(purchaseDateISO, closingDay) {
    const iso = purchaseDateISO || DateUtils.today();
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    if (!closingDay || closingDay < 1 || closingDay > 31) {
        return `${y}-${String(m).padStart(2, '0')}`;
    }
    const baseMonth = `${y}-${String(m).padStart(2, '0')}`;
    return d >= closingDay ? DateUtils.addMonths(baseMonth, 1) : baseMonth;
}

export const CardModel = {
    async getCards(uid) {
        const snap = await getDoc(getRef(uid));
        return snap.exists() ? (snap.data().cards || []) : [];
    },

    async saveCards(uid, cards) {
        await setDoc(getRef(uid), { cards });
    }
};
