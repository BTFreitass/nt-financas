/**
 * ExportUtils — exportação completa (JSON + CSV) e restauração de backup JSON.
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { state } from '../state.js';
import { DateUtils } from './DateUtils.js';
import { getTxType } from './sanitize.js';
import {
    collection, doc, getDocs, getDoc, setDoc, writeBatch
} from 'firebase/firestore';

async function fetchCollection(path) {
    const snap = await getDocs(collection(db, ...path));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function restoreCollection(basePath, colName, items) {
    if (!Array.isArray(items) || !items.length) return;
    const CHUNK = 450;
    for (let i = 0; i < items.length; i += CHUNK) {
        const batch = writeBatch(db);
        items.slice(i, i + CHUNK).forEach(item => {
            const { id, ...rest } = item;
            const ref = id
                ? doc(db, ...basePath, colName, id)
                : doc(collection(db, ...basePath, colName));
            batch.set(ref, rest, { merge: true });
        });
        await batch.commit();
    }
}

export const ExportUtils = {
    async exportDatabaseToJson() {
        const uid = state.currentUser?.uid;
        if (!uid) {
            alert('Precisas de estar autenticado para exportar os dados.');
            return;
        }

        const base = ['artifacts', APP_ID, 'users', uid];
        const [transactions, clients, savings, loans, subscriptions, accounts, rules, prefsSnap, cardsSnap] = await Promise.all([
            fetchCollection([...base, 'transactions']),
            fetchCollection([...base, 'clients']),
            fetchCollection([...base, 'savings']),
            fetchCollection([...base, 'loans']),
            fetchCollection([...base, 'subscriptions']),
            fetchCollection([...base, 'accounts']),
            fetchCollection([...base, 'rules']),
            getDoc(doc(db, ...base, 'settings', 'prefs')),
            getDoc(doc(db, ...base, 'settings', 'cards'))
        ]);

        const prefs = prefsSnap.exists() ? prefsSnap.data() : {};
        const cards = cardsSnap.exists() ? (cardsSnap.data().cards ?? []) : [];

        const exportData = {
            version:            3,
            exportedAt:         new Date().toISOString(),
            uid,
            transactions,
            clients,
            savings,
            loans,
            subscriptions,
            accounts,
            rules,
            budgets:            prefs.budgets            ?? {},
            customCategories:   prefs.customCategories   ?? [],
            customMethods:      prefs.customMethods      ?? [],
            customMethodsOrder: prefs.customMethodsOrder ?? [],
            cards
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = `backup_financas_${DateUtils.today()}.json`;
        a.click();
        URL.revokeObjectURL(url);
    },

    /** Restaura um ficheiro de backup JSON exportado anteriormente */
    async importDatabaseFromJson(file) {
        const uid = state.currentUser?.uid;
        if (!uid) throw new Error('Precisas de estar autenticado para restaurar backup.');

        const text = await file.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            throw new Error('Ficheiro JSON inválido.');
        }

        if (!data || typeof data !== 'object' || (!Array.isArray(data.transactions) && !Array.isArray(data.clients))) {
            throw new Error('Formato de backup não reconhecido.');
        }

        const base = ['artifacts', APP_ID, 'users', uid];
        await Promise.all([
            restoreCollection(base, 'transactions',  data.transactions  || []),
            restoreCollection(base, 'clients',       data.clients       || []),
            restoreCollection(base, 'savings',       data.savings       || []),
            restoreCollection(base, 'loans',         data.loans         || []),
            restoreCollection(base, 'subscriptions', data.subscriptions || []),
            restoreCollection(base, 'accounts',      data.accounts      || []),
            restoreCollection(base, 'rules',         data.rules         || [])
        ]);

        await setDoc(doc(db, ...base, 'settings', 'prefs'), {
            budgets:            data.budgets            ?? {},
            customCategories:   data.customCategories   ?? [],
            customMethods:      data.customMethods      ?? [],
            customMethodsOrder: data.customMethodsOrder ?? []
        }, { merge: true });

        if (Array.isArray(data.cards)) {
            await setDoc(doc(db, ...base, 'settings', 'cards'), { cards: data.cards });
        }

        return {
            transactions: (data.transactions || []).length,
            clients:      (data.clients || []).length,
            cards:        (data.cards || []).length
        };
    },

    /** Exporta transações para CSV compatível com Excel (UTF-8 com BOM) */
    exportTransactionsToCSV(transactions, filenamePrefix = 'transacoes') {
        const headers = ['Data', 'Mês', 'Tipo', 'Descrição', 'Categoria', 'Método', 'Banco', 'Local', 'Valor', 'Pago'];
        const csvEsc  = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows    = (transactions || []).map(t => [
            t.date || '',
            t.monthKey || '',
            getTxType(t),
            t.desc || '',
            t.category || '',
            t.method || '',
            t.bank || '',
            t.place || '',
            (parseFloat(t.amount) || 0).toFixed(2).replace('.', ','),
            t.paid ? 'Sim' : 'Não'
        ].map(csvEsc).join(';'));

        const csv  = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = `${filenamePrefix}_${DateUtils.today()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }
};
