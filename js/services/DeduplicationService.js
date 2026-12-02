/**
 * DeduplicationService — detecta possíveis transações duplicadas antes de importar
 * extratos CSV, PDF ou Open Finance.
 */
import { DateUtils } from '../utils/DateUtils.js';

const norm = (s) => String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Similaridade simples por sobreposição de tokens (Jaccard) */
function textSimilarity(a, b) {
    const na = norm(a);
    const nb = norm(b);
    if (!na || !nb) return 0;
    if (na === nb || na.includes(nb) || nb.includes(na)) return 1;
    const setA = new Set(na.split(' ').filter(w => w.length > 1));
    const setB = new Set(nb.split(' ').filter(w => w.length > 1));
    if (!setA.size || !setB.size) return 0;
    let inter = 0;
    setA.forEach(w => { if (setB.has(w)) inter++; });
    return inter / (setA.size + setB.size - inter);
}

/**
 * Marca cada item importado com `isDuplicate: boolean` e `duplicateOf?: string`
 * comparando com `existingTransactions` (mesmo valor ±0.01, data ±1 dia, descrição similar >= 0.5).
 * @param {Array} incomingItems
 * @param {Array} existingTransactions
 * @returns {Array}
 */
export function flagDuplicates(incomingItems, existingTransactions) {
    const existing = existingTransactions || [];
    return (incomingItems || []).map(item => {
        const amt  = Math.abs(parseFloat(item.amount) || 0);
        const date = item.date || DateUtils.today();

        const match = existing.find(ex => {
            const exAmt = Math.abs(parseFloat(ex.amount) || 0);
            if (Math.abs(amt - exAmt) > 0.01) return false;

            const exDate = ex.date || (ex.createdAt ? ex.createdAt.slice(0, 10) : '');
            if (exDate && Math.abs(DateUtils.daysBetween(exDate, date)) > 1) return false;

            return textSimilarity(item.desc, ex.desc) >= 0.5;
        });

        return {
            ...item,
            isDuplicate: Boolean(match),
            duplicateOf: match?.id || null
        };
    });
}
