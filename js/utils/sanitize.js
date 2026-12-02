/** Escapa caracteres HTML especiais para prevenir XSS em innerHTML e atributos. */
export const esc = (str) =>
    String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

/**
 * Helper de retrocompatibilidade para determinar o tipo de transação:
 * 'income' | 'expense' | 'transfer'
 */
export const getTxType = (t) => {
    if (!t) return 'expense';
    if (t.type === 'income' || t.type === 'expense' || t.type === 'transfer') return t.type;
    return t.category === 'Receita' ? 'income' : 'expense';
};

export const isIncome   = (t) => getTxType(t) === 'income';
export const isExpense  = (t) => getTxType(t) === 'expense';
export const isTransfer = (t) => getTxType(t) === 'transfer';

/** Gera hash SHA-256 em hexadecimal (usado para PIN e índice de CPF) */
export async function sha256Hex(text) {
    const str = String(text || '');
    if (typeof crypto !== 'undefined' && crypto.subtle) {
        const buf  = new TextEncoder().encode(str);
        const hash = await crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(hash))
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
    }
    // Fallback determinístico simples em ambientes sem subtle (ex: jsdom sem webcrypto)
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}
