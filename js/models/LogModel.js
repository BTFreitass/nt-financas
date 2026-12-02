/**
 * LogModel — registo de eventos do sistema para o painel de administração.
 * Path: artifacts/{APP_ID}/logs/{logId}
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import {
    collection, addDoc, getDocs, query, orderBy, limit
} from 'firebase/firestore';

const logsRef = () => collection(db, 'artifacts', APP_ID, 'logs');

export const LogModel = {
    async write(type, uid, meta = {}) {
        try {
            await addDoc(logsRef(), {
                type,
                uid:       uid   || '',
                email:     meta.email   || '',
                name:      meta.name    || '',
                message:   meta.message || '',
                userAgent: typeof navigator !== 'undefined' ? (navigator.userAgent || '').slice(0, 120) : '',
                timestamp: new Date().toISOString()
            });
        } catch (_) {
            // Logs nunca devem bloquear o fluxo principal
        }
    },

    async getLast(n = 100) {
        const q    = query(logsRef(), orderBy('timestamp', 'desc'), limit(n));
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    }
};
