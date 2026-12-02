/**
 * AccountModel — CRUD de contas/carteiras bancárias com saldo contínuo.
 * Path: artifacts/{APP_ID}/users/{uid}/accounts/{accountId}
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { getTxType } from '../utils/sanitize.js';
import {
    collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot
} from 'firebase/firestore';

const getRef    = (uid)     => collection(db, 'artifacts', APP_ID, 'users', uid, 'accounts');
const getDocRef = (uid, id) => doc(db, 'artifacts', APP_ID, 'users', uid, 'accounts', id);

/**
 * Calcula o saldo atual de cada conta com base no saldo inicial + transações pagas vinculadas.
 * @param {Array} accounts
 * @param {Array} transactions
 * @returns {Map<string, number>}
 */
export function calcAccountBalances(accounts, transactions) {
    const map = new Map();
    (accounts || []).forEach(a => map.set(a.id, parseFloat(a.initialBalance) || 0));

    (transactions || []).forEach(t => {
        if (!t.paid) return;
        const amt  = parseFloat(t.amount) || 0;
        const type = getTxType(t);

        if (type === 'income' && t.accountId && map.has(t.accountId)) {
            map.set(t.accountId, map.get(t.accountId) + amt);
        } else if (type === 'expense' && t.accountId && map.has(t.accountId)) {
            map.set(t.accountId, map.get(t.accountId) - amt);
        } else if (type === 'transfer') {
            if (t.accountId && map.has(t.accountId)) {
                map.set(t.accountId, map.get(t.accountId) - amt);
            }
            if (t.toAccountId && map.has(t.toAccountId)) {
                map.set(t.toAccountId, map.get(t.toAccountId) + amt);
            }
        }
    });

    return map;
}

export const AccountModel = {
    async add(uid, { name, type = 'checking', initialBalance = 0, color = '#6366f1' }) {
        return addDoc(getRef(uid), {
            name,
            type, // 'checking' | 'savings' | 'cash' | 'investment'
            initialBalance: parseFloat(initialBalance) || 0,
            color,
            createdAt: new Date().toISOString()
        });
    },

    async update(uid, id, data) {
        await updateDoc(getDocRef(uid, id), data);
    },

    async delete(uid, id) {
        await deleteDoc(getDocRef(uid, id));
    },

    subscribe(uid, callback, onError = null) {
        return onSnapshot(
            getRef(uid),
            snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
            err  => {
                console.error('AccountModel.subscribe error:', err);
                if (onError) onError(err);
            }
        );
    }
};
