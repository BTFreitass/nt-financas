/**
 * DateUtils — utilitário global de datas para NT Finanças.
 * Sempre utiliza data LOCAL (evita bugs de UTC após 21h no fuso BRT / UTC-3).
 * Padrão ISO (YYYY-MM-DD) para o banco; DD/MM/YYYY para a UI.
 */

const pad2 = (n) => String(n).padStart(2, '0');

export const DateUtils = {
    /** Converte um Date para YYYY-MM-DD no fuso local */
    formatLocalISO(date) {
        const d = date instanceof Date ? date : new Date(date);
        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    },

    /** Converte um Date para YYYY-MM no fuso local */
    formatLocalMonth(date) {
        const d = date instanceof Date ? date : new Date(date);
        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    },

    /** Hoje em ISO local: YYYY-MM-DD */
    today() {
        return this.formatLocalISO(new Date());
    },

    /** Mês corrente local: YYYY-MM */
    currentMonth() {
        return this.formatLocalMonth(new Date());
    },

    /**
     * Retorna YYYY-MM deslocado em `offsetMonths` a partir de `monthKey` (ou mês atual).
     * @param {string} monthKey - YYYY-MM
     * @param {number} offsetMonths - ex: -1 (mês anterior), +1 (próximo mês)
     * @returns {string}
     */
    addMonths(monthKey, offsetMonths) {
        const [y, m] = (monthKey || this.currentMonth()).split('-').map(Number);
        const d = new Date(y, m - 1 + offsetMonths, 1);
        return this.formatLocalMonth(d);
    },

    /**
     * Converte qualquer formato reconhecido para ISO (YYYY-MM-DD).
     * Suporta: ISO, DD/MM/YYYY, DD/MM/YY.
     * @param {string} raw
     * @returns {string}
     */
    toISO(raw) {
        if (!raw) return this.today();
        const s = String(raw).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
        if (br) {
            const d  = br[1].padStart(2, '0');
            const m  = br[2].padStart(2, '0');
            const yr = br[3].length === 2 ? '20' + br[3] : br[3];
            return `${yr}-${m}-${d}`;
        }
        return this.today();
    },

    /** Formata ISO para DD/MM/YYYY */
    toBR(iso) {
        if (!iso) return '—';
        const parts = String(iso).slice(0, 10).split('-');
        if (parts.length !== 3) return '—';
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    },

    /** Formata ISO para DD/MM */
    toShortBR(iso) {
        if (!iso) return '—';
        const parts = String(iso).slice(0, 10).split('-');
        if (parts.length < 3) return '—';
        return `${parts[2]}/${parts[1]}`;
    },

    /** Extrai YYYY-MM de uma data ISO */
    toMonthKey(iso) {
        if (!iso) return this.currentMonth();
        return String(iso).slice(0, 7);
    },

    /** Número de meses entre duas datas ISO (inclusivo em ambas as pontas) */
    monthsBetween(startISO, endISO) {
        if (!startISO || !endISO) return 1;
        const [sy, sm] = startISO.slice(0, 7).split('-').map(Number);
        const [ey, em] = endISO.slice(0, 7).split('-').map(Number);
        return Math.max(1, (ey - sy) * 12 + (em - sm) + 1);
    },

    /** Devolve label legível: "Jan 2025" */
    monthKeyToLabel(mk) {
        if (!mk) return '';
        const [y, m] = mk.split('-').map(Number);
        const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        return `${months[m - 1]} ${y}`;
    },

    /** Formata de forma relativa: "hoje", "ontem" ou DD/MM/YYYY */
    toRelative(iso) {
        if (!iso) return '—';
        const t = this.today();
        const s = iso.slice(0, 10);
        if (s === t) return 'hoje';
        const [y, m, d] = t.split('-').map(Number);
        const yest = new Date(y, m - 1, d - 1);
        if (s === this.formatLocalISO(yest)) return 'ontem';
        return this.toBR(s);
    },

    /** Último dia do mês para um YYYY-MM */
    lastDayOfMonth(monthKey) {
        const [y, m] = monthKey.split('-').map(Number);
        return new Date(y, m, 0).getDate();
    },

    /** Gera data ISO para o dia X do mês (clamp ao último dia do mês) */
    dateForDay(monthKey, day) {
        const last    = this.lastDayOfMonth(monthKey);
        const clamped = Math.min(Math.max(1, day), last);
        return `${monthKey}-${pad2(clamped)}`;
    },

    /** Diferença em dias entre duas datas ISO (end - start) */
    daysBetween(startISO, endISO) {
        if (!startISO || !endISO) return 0;
        const [sy, sm, sd] = startISO.slice(0, 10).split('-').map(Number);
        const [ey, em, ed] = endISO.slice(0, 10).split('-').map(Number);
        const d1 = new Date(sy, sm - 1, sd);
        const d2 = new Date(ey, em - 1, ed);
        return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
    }
};
