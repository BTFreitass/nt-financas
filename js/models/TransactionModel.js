/**
 * TransactionModel — CRUD de transações financeiras no Firestore.
 * Suporta modo pessoal (por uid) e modo partilhado (por spaceId),
 * separação de tipo (income/expense/transfer), contas, recibos, split e writeBatch atômico.
 */
import { db } from '../firebase.js';
import { APP_ID, currentMonthKey } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import { getTxType } from '../utils/sanitize.js';
import {
    collection, doc, addDoc, updateDoc, deleteDoc,
    onSnapshot, writeBatch
} from 'firebase/firestore';

const getActiveRef = (uid, spaceId = null) => spaceId
    ? collection(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'transactions')
    : collection(db, 'artifacts', APP_ID, 'users', uid, 'transactions');

const getActiveDocRef = (uid, id, spaceId = null) => spaceId
    ? doc(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'transactions', id)
    : doc(db, 'artifacts', APP_ID, 'users', uid, 'transactions', id);

/** Executa operações em chunks de até 450 writes (limite do Firestore = 500) */
async function commitInChunks(items, applyFn) {
    const CHUNK = 450;
    for (let i = 0; i < items.length; i += CHUNK) {
        const batch = writeBatch(db);
        const slice = items.slice(i, i + CHUNK);
        slice.forEach(item => applyFn(batch, item));
        await batch.commit();
    }
}

export const TransactionModel = {
    /**
     * Adiciona uma ou mais transações (suporta parcelas com writeBatch atômico).
     */
    async add(uid, {
        desc, amount, category,
        type            = null,
        installments    = 1,
        method          = 'Dinheiro/Pix',
        dateKey         = currentMonthKey,
        date            = '',
        bank            = '',
        place           = '',
        clientId        = '',
        accountId       = '',
        toAccountId     = '',
        receiptUrl      = '',
        splitRatio      = null,
        subscriptionId  = null,
        loanId          = null,
        isRolledBalance = false,
        paid            = null
    }, spaceId = null) {
        const ref      = getActiveRef(uid, spaceId);
        const n        = Math.max(1, Math.floor(installments));
        const part     = parseFloat((amount / n).toFixed(2));
        const baseDate = date || DateUtils.today();
        const txType   = type || (category === 'Receita' ? 'income' : 'expense');

        // Com parcelas, ancora pela data informada (ou dateKey se 1x / ciclo de fatura calculado)
        const [baseYear, baseMonth] = (n > 1 ? baseDate : (dateKey || DateUtils.toMonthKey(baseDate))).split('-').map(Number);
        const installmentGroupId = n > 1
            ? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
            : null;

        const entries = [];
        for (let i = 0; i < n; i++) {
            const d = new Date(baseYear, baseMonth - 1 + i, 1);
            const monthKey = DateUtils.formatLocalMonth(d);

            let entryDate = baseDate;
            if (i > 0) {
                const [dy, dm, dd] = baseDate.split('-').map(Number);
                const targetMonth  = DateUtils.formatLocalMonth(new Date(dy, dm - 1 + i, 1));
                entryDate = DateUtils.dateForDay(targetMonth, dd);
            }

            const defaultPaid = (method === 'Dinheiro/Pix' || method === 'Cartão Débito' || txType === 'income' || txType === 'transfer');
            const entry = {
                desc:        n > 1 ? `${desc} (${i + 1}/${n})` : desc,
                amount:      part,
                type:        txType,
                category:    category || (txType === 'income' ? 'Salário' : 'Outros'),
                method,
                bank:        bank || '',
                place:       place || '',
                clientId:    clientId || '',
                accountId:   accountId || '',
                toAccountId: toAccountId || '',
                receiptUrl:  receiptUrl || '',
                monthKey,
                date:        entryDate,
                paid:        paid !== null ? Boolean(paid) : defaultPaid,
                creator:     uid,
                createdAt:   new Date().toISOString()
            };
            if (subscriptionId)        entry.subscriptionId     = subscriptionId;
            if (loanId)                entry.loanId             = loanId;
            if (installmentGroupId)    entry.installmentGroupId = installmentGroupId;
            if (isRolledBalance)       entry.isRolledBalance    = true;
            if (splitRatio !== null)   entry.splitRatio         = splitRatio;
            entries.push(entry);
        }

        if (entries.length === 1) {
            await addDoc(ref, entries[0]);
        } else {
            await commitInChunks(entries, (batch, entry) => {
                const newDocRef = doc(ref);
                batch.set(newDocRef, entry);
            });
        }
    },

    async togglePaid(uid, transaction, spaceId = null) {
        await updateDoc(getActiveDocRef(uid, transaction.id, spaceId), { paid: !transaction.paid });
    },

    async update(uid, id, data, spaceId = null) {
        const payload = {};
        const allowed = ['desc', 'amount', 'type', 'category', 'method', 'bank', 'place', 'date', 'monthKey', 'accountId', 'toAccountId', 'clientId', 'receiptUrl', 'splitRatio', 'paid'];
        allowed.forEach(k => {
            if (data[k] !== undefined) payload[k] = data[k];
        });
        if (payload.category && !payload.type) {
            payload.type = getTxType(payload);
        }
        await updateDoc(getActiveDocRef(uid, id, spaceId), payload);
    },

    async delete(uid, id, spaceId = null) {
        await deleteDoc(getActiveDocRef(uid, id, spaceId));
    },

    /** Apaga uma lista de transações em batches seguros (chunks <= 450) */
    async clearAll(uid, transactions, spaceId = null) {
        if (!transactions?.length) return;
        await commitInChunks(transactions, (batch, t) => {
            const id = typeof t === 'string' ? t : t.id;
            batch.delete(getActiveDocRef(uid, id, spaceId));
        });
    },

    /** Marca múltiplas transações como pagas/pendentes em batch */
    async bulkSetPaid(uid, ids, paid = true, spaceId = null) {
        if (!ids?.length) return;
        await commitInChunks(ids, (batch, id) => {
            batch.update(getActiveDocRef(uid, id, spaceId), { paid });
        });
    },

    /** Atualiza campos comuns em múltiplas transações em batch */
    async bulkUpdateFields(uid, ids, fields, spaceId = null) {
        if (!ids?.length) return;
        await commitInChunks(ids, (batch, id) => {
            batch.update(getActiveDocRef(uid, id, spaceId), fields);
        });
    },

    subscribe(uid, callback, spaceId = null, onError = null) {
        return onSnapshot(
            getActiveRef(uid, spaceId),
            snap => { callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))); },
            err  => {
                console.error('TransactionModel.subscribe error:', err);
                if (onError) onError(err);
            }
        );
    }
};
