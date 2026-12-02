/**
 * SavingsModel — CRUD de cofrinhos (savings jars) no Firestore.
 * Suporta histórico de aportes/saques, rendimento CDI acumulado e modo pessoal/partilhado.
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import {
    collection, doc, addDoc, updateDoc, deleteDoc,
    onSnapshot, increment, arrayUnion
} from 'firebase/firestore';

const getRef = (uid, spaceId = null) => spaceId
    ? collection(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'savings')
    : collection(db, 'artifacts', APP_ID, 'users', uid, 'savings');

const getDocRef = (uid, id, spaceId = null) => spaceId
    ? doc(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'savings', id)
    : doc(db, 'artifacts', APP_ID, 'users', uid, 'savings', id);

export const SavingsModel = {
    async add(uid, { name, emoji = '🐷', goal = 0, color = '#6366f1', yieldRate = 0 }, spaceId = null) {
        await addDoc(getRef(uid, spaceId), {
            name,
            emoji,
            goal:      parseFloat(goal)      || 0,
            yieldRate: parseFloat(yieldRate) || 0,
            saved:     0,
            color,
            history:   [],
            creator:   uid,
            createdAt: new Date().toISOString()
        });
    },

    async update(uid, id, data, spaceId = null) {
        await updateDoc(getDocRef(uid, id, spaceId), data);
    },

    async deposit(uid, id, amount, spaceId = null, note = '') {
        const val = parseFloat(amount);
        await updateDoc(getDocRef(uid, id, spaceId), {
            saved: increment(val),
            history: arrayUnion({
                type: 'deposit',
                amount: val,
                date: DateUtils.today(),
                note,
                at: new Date().toISOString()
            })
        });
    },

    async withdraw(uid, id, amount, spaceId = null, note = '') {
        const val = parseFloat(amount);
        await updateDoc(getDocRef(uid, id, spaceId), {
            saved: increment(-val),
            history: arrayUnion({
                type: 'withdraw',
                amount: val,
                date: DateUtils.today(),
                note,
                at: new Date().toISOString()
            })
        });
    },

    async delete(uid, id, spaceId = null) {
        await deleteDoc(getDocRef(uid, id, spaceId));
    },

    subscribe(uid, callback, spaceId = null, onError = null) {
        return onSnapshot(
            getRef(uid, spaceId),
            snap => { callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))); },
            err  => {
                console.error('SavingsModel.subscribe error:', err);
                if (onError) onError(err);
            }
        );
    },

    /** Estima rendimento acumulado até hoje com base no histórico de aportes e taxa anual */
    calcAccumulatedYield(jar) {
        const rate = parseFloat(jar?.yieldRate) || 0;
        if (rate <= 0) return 0;
        const today = DateUtils.today();
        const dailyRate = Math.pow(1 + rate / 100, 1 / 365) - 1;
        const history = Array.isArray(jar.history) ? jar.history : [];
        if (!history.length) {
            const days = Math.max(0, DateUtils.daysBetween((jar.createdAt || today).slice(0, 10), today));
            return (jar.saved || 0) * (Math.pow(1 + dailyRate, days) - 1);
        }
        let acc = 0;
        for (const h of history) {
            const days = Math.max(0, DateUtils.daysBetween((h.date || today).slice(0, 10), today));
            const sign = h.type === 'withdraw' ? -1 : 1;
            acc += sign * (h.amount || 0) * (Math.pow(1 + dailyRate, days) - 1);
        }
        return Math.max(0, acc);
    }
};
