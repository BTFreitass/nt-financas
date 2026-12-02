/**
 * RuleModel — regras de categorização automática por palavra-chave.
 * Path: artifacts/{APP_ID}/users/{uid}/rules/{ruleId}
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import {
    collection, doc, addDoc, deleteDoc, onSnapshot
} from 'firebase/firestore';

const getRef    = (uid)     => collection(db, 'artifacts', APP_ID, 'users', uid, 'rules');
const getDocRef = (uid, id) => doc(db, 'artifacts', APP_ID, 'users', uid, 'rules', id);

/**
 * Aplica a primeira regra compatível a uma transação (case-insensitive, sem acentos).
 * @param {string} desc
 * @param {Array} rules - [{ pattern, category, method?, bank?, type? }]
 * @returns {Object|null}
 */
export function matchCategorizationRule(desc, rules) {
    if (!desc || !Array.isArray(rules) || !rules.length) return null;
    const norm = (s) => String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const haystack = norm(desc);
    for (const rule of rules) {
        const needle = norm(rule.pattern).trim();
        if (needle && haystack.includes(needle)) {
            return rule;
        }
    }
    return null;
}

export const RuleModel = {
    async add(uid, { pattern, category, method = '', bank = '', type = 'expense' }) {
        return addDoc(getRef(uid), {
            pattern:  pattern.trim(),
            category,
            method,
            bank:     bank.trim(),
            type,
            createdAt: new Date().toISOString()
        });
    },

    async delete(uid, id) {
        await deleteDoc(getDocRef(uid, id));
    },

    subscribe(uid, callback, onError = null) {
        return onSnapshot(
            getRef(uid),
            snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
            err  => {
                console.error('RuleModel.subscribe error:', err);
                if (onError) onError(err);
            }
        );
    }
};
