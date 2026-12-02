/**
 * ReportService — geração de relatórios PDF usando jsPDF (empacotado via npm/Vite).
 */
import { jsPDF } from 'jspdf';
import { DateUtils } from '../utils/DateUtils.js';
import { isIncome, isExpense } from '../utils/sanitize.js';

const fmt = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const ReportService = {
    generate(transactions, { from, to }, userName = '') {
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

        /* ── Cabeçalho ── */
        doc.setFillColor(99, 102, 241);
        doc.rect(0, 0, 210, 28, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(18);
        doc.setFont('helvetica', 'bold');
        doc.text('NT Finanças', 14, 12);
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.text(`Relatório de ${this._fmtDate(from)} a ${this._fmtDate(to)}`, 14, 20);
        if (userName) doc.text(userName, 196, 20, { align: 'right' });

        let y = 36;
        doc.setTextColor(30, 30, 30);

        const filtered = (transactions || []).filter(t => {
            if (!t.monthKey) return false;
            const d     = t.date || `${t.monthKey}-01`;
            const dFrom = from || '0000-01-01';
            const dTo   = to   || '9999-12-31';
            return d >= dFrom && d <= dTo;
        });

        /* ── Resumo ── */
        const income   = filtered.filter(isIncome).reduce((s, t) => s + t.amount, 0);
        const expenses = filtered.filter(isExpense).reduce((s, t) => s + t.amount, 0);
        const balance  = income - expenses;

        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14, y, 182, 28, 3, 3, 'F');
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        doc.text('RECEITAS', 22, y + 8);
        doc.text('DESPESAS', 84, y + 8);
        doc.text('SALDO', 150, y + 8);
        doc.setFontSize(11);
        doc.setTextColor(16, 185, 129);   doc.text(fmt(income),   22, y + 20);
        doc.setTextColor(239, 68, 68);    doc.text(fmt(expenses), 84, y + 20);
        doc.setTextColor(balance >= 0 ? 99 : 239, balance >= 0 ? 102 : 68, balance >= 0 ? 241 : 68);
        doc.text(fmt(balance), 150, y + 20);
        y += 36;

        /* ── Por categoria ── */
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('GASTOS POR CATEGORIA', 14, y);
        y += 5;

        const cats = {};
        filtered.filter(isExpense).forEach(t => {
            cats[t.category] = (cats[t.category] || 0) + t.amount;
        });
        const sortedCats = Object.entries(cats).sort((a, b) => b[1] - a[1]);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        sortedCats.forEach(([cat, val]) => {
            if (y > 260) { doc.addPage(); y = 20; }
            doc.setTextColor(51, 65, 85);
            doc.text(`• ${cat}`, 18, y);
            doc.setTextColor(100, 116, 139);
            doc.text(fmt(val), 196, y, { align: 'right' });
            y += 6;
        });
        y += 6;

        /* ── Tabela de transações ── */
        if (y > 240) { doc.addPage(); y = 20; }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(71, 85, 105);
        doc.text('TRANSAÇÕES', 14, y);
        y += 4;

        doc.setFillColor(241, 245, 249);
        doc.rect(14, y, 182, 8, 'F');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text('DESCRIÇÃO', 16, y + 5.5);
        doc.text('CATEGORIA', 90, y + 5.5);
        doc.text('MÉTODO', 132, y + 5.5);
        doc.text('VALOR', 196, y + 5.5, { align: 'right' });
        y += 10;

        doc.setFont('helvetica', 'normal');
        filtered.forEach((t, i) => {
            if (y > 272) { doc.addPage(); y = 20; }
            if (i % 2 === 0) {
                doc.setFillColor(250, 251, 252);
                doc.rect(14, y - 3, 182, 7, 'F');
            }
            doc.setTextColor(30, 41, 59);
            const desc = t.desc?.length > 35 ? t.desc.slice(0, 33) + '…' : (t.desc || '');
            doc.text(desc, 16, y + 1.5);
            doc.setTextColor(100, 116, 139);
            doc.text(t.category || '', 90, y + 1.5);
            doc.text(t.method   || '', 132, y + 1.5);
            const inc = isIncome(t);
            doc.setTextColor(inc ? 16 : 239, inc ? 185 : 68, inc ? 129 : 68);
            doc.text(fmt(t.amount), 196, y + 1.5, { align: 'right' });
            y += 7;
        });

        /* ── Rodapé ── */
        const pages = doc.getNumberOfPages();
        for (let i = 1; i <= pages; i++) {
            doc.setPage(i);
            doc.setFontSize(7);
            doc.setTextColor(148, 163, 184);
            doc.text(`NT Finanças · Relatório gerado em ${DateUtils.toBR(DateUtils.today())}`, 14, 290);
            doc.text(`Página ${i} de ${pages}`, 196, 290, { align: 'right' });
        }

        const filename = `ntfinancas_${from || 'inicio'}_${to || 'fim'}.pdf`;
        doc.save(filename);
    },

    _fmtDate(iso) {
        return DateUtils.toBR(iso);
    }
};
