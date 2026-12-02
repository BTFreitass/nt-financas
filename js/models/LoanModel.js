/**
 * LoanModel — CRUD de empréstimos no Firestore.
 * Suporta direção ('lent' A Receber / 'borrowed' A Pagar), juros simples ou compostos (Tabela Price),
 * e modo pessoal / partilhado.
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import {
    collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, arrayUnion, arrayRemove
} from 'firebase/firestore';

const getRef = (uid, spaceId = null) => spaceId
    ? collection(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'loans')
    : collection(db, 'artifacts', APP_ID, 'users', uid, 'loans');

const getDocRef = (uid, id, spaceId = null) => spaceId
    ? doc(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'loans', id)
    : doc(db, 'artifacts', APP_ID, 'users', uid, 'loans', id);

export const LoanModel = {
    async add(uid, {
        debtor, amount, interestRate = 0,
        interestType = 'simple',
        direction    = 'lent',
        startDate    = '', dueDate = '',
        installments = 1, paymentDay = null,
        paymentType  = 'Saldo',
        method       = 'Dinheiro', notes = ''
    }, spaceId = null) {
        await addDoc(getRef(uid, spaceId), {
            debtor,
            amount:       parseFloat(amount),
            interestRate: parseFloat(interestRate) || 0,
            interestType: interestType === 'compound' ? 'compound' : 'simple',
            direction:    direction === 'borrowed' ? 'borrowed' : 'lent',
            startDate,
            dueDate,
            installments: Math.max(1, parseInt(installments) || 1),
            paymentDay:   paymentDay ? parseInt(paymentDay) : null,
            paymentType,
            method,
            notes,
            paidMonths:   [],
            creator:      uid,
            createdAt:    new Date().toISOString()
        });
    },

    async update(uid, id, data, spaceId = null) {
        await updateDoc(getDocRef(uid, id, spaceId), data);
    },

    async togglePaidForMonth(uid, id, isPaidForMonth, monthKey, spaceId = null) {
        const docRef = getDocRef(uid, id, spaceId);
        if (isPaidForMonth) {
            await updateDoc(docRef, { paidMonths: arrayRemove(monthKey) });
        } else {
            await updateDoc(docRef, { paidMonths: arrayUnion(monthKey) });
        }
    },

    async delete(uid, id, spaceId = null) {
        await deleteDoc(getDocRef(uid, id, spaceId));
    },

    subscribe(uid, callback, spaceId = null, onError = null) {
        return onSnapshot(
            getRef(uid, spaceId),
            snap => { callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))); },
            err  => {
                console.error('LoanModel.subscribe error:', err);
                if (onError) onError(err);
            }
        );
    },

    /**
     * Calcula o valor total do empréstimo (principal + juros).
     * Suporta 'simple' (juros simples) e 'compound' (Tabela Price / juros compostos).
     */
    calcTotal(amount, rate, startDate, dueDate, { interestType = 'simple', installments = 1 } = {}) {
        const a = parseFloat(amount) || 0;
        const r = (parseFloat(rate) || 0) / 100;
        if (!r || a <= 0) return a;

        const n = (startDate && dueDate && startDate <= dueDate)
            ? DateUtils.monthsBetween(startDate, dueDate)
            : Math.max(1, parseInt(installments) || 1);

        if (interestType === 'compound') {
            if (n <= 1) return a * (1 + r);
            // Tabela Price: PMT = a * [r(1+r)^n / ((1+r)^n - 1)], Total = PMT * n
            const factor = Math.pow(1 + r, n);
            const pmt    = a * (r * factor) / (factor - 1);
            return pmt * n;
        }

        // Juros simples
        return a * (1 + r * n);
    },

    /** Calcula quanto falta pagar considerando parcelas já quitadas */
    calcRemaining(loan) {
        const total        = this.calcTotal(loan.amount, loan.interestRate, loan.startDate, loan.dueDate, {
            interestType: loan.interestType || 'simple',
            installments: loan.installments || 1
        });
        const installments = Math.max(1, loan.installments || 1);
        const paidCount    = Math.min(installments, (loan.paidMonths || []).length);
        return Math.max(0, total * ((installments - paidCount) / installments));
    }
};
