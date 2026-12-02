import { describe, it, expect, vi } from 'vitest';

// Mock firebase.js para testar funções puras de modelos sem conectar ao Firestore
vi.mock('../js/firebase.js', () => ({ db: {}, auth: {}, storage: {}, functions: {} }));

import { LoanModel } from '../js/models/LoanModel.js';
import { effectiveDay, calcBillingMonth } from '../js/models/CardModel.js';
import { calcAccountBalances } from '../js/models/AccountModel.js';

describe('LoanModel calculations', () => {
    it('calcula juros simples corretamente', () => {
        const total = LoanModel.calcTotal(1000, 5, '2026-01-01', '2026-04-01', { interestType: 'simple' });
        // 4 meses inclusivos (Jan, Fev, Mar, Abr) -> 1000 * (1 + 0.05 * 4) = 1200
        expect(total).toBeCloseTo(1200, 2);
    });

    it('calcula juros compostos (Tabela Price) corretamente', () => {
        const total = LoanModel.calcTotal(1000, 10, '', '', { interestType: 'compound', installments: 2 });
        // PMT = 1000 * (0.1 * 1.21 / 0.21) = 576.1905 -> Total = 1152.38
        expect(total).toBeCloseTo(1152.38, 1);
    });

    it('calcula valor restante descontando parcelas pagas', () => {
        const rem = LoanModel.calcRemaining({
            amount: 1000,
            interestRate: 0,
            installments: 4,
            paidMonths: ['2026-01', '2026-02']
        });
        expect(rem).toBeCloseTo(500, 2);
    });
});

describe('CardModel billing cycle & effectiveDay', () => {
    it('prorroga vencimento de sábado e domingo para segunda-feira', () => {
        // 2026-05-02 é Sábado -> prorroga para segunda dia 4
        const sat = effectiveDay(2026, 4, 2);
        expect(sat.day).toBe(4);
        expect(sat.postponed).toBe(true);
        expect(sat.weekday).toBe('Seg');

        // 2026-05-03 é Domingo -> prorroga para segunda dia 4
        const sun = effectiveDay(2026, 4, 3);
        expect(sun.day).toBe(4);
        expect(sun.postponed).toBe(true);
    });

    it('joga compra feita no dia ou após fechamento para a fatura do mês seguinte', () => {
        expect(calcBillingMonth('2026-05-10', 15)).toBe('2026-05');
        expect(calcBillingMonth('2026-05-15', 15)).toBe('2026-06');
        expect(calcBillingMonth('2026-12-20', 15)).toBe('2027-01');
    });
});

describe('AccountModel balance calculation', () => {
    it('calcula saldo contínuo com receitas, despesas e transferências pagas', () => {
        const accounts = [
            { id: 'acc1', name: 'Nubank', initialBalance: 1000 },
            { id: 'acc2', name: 'Carteira', initialBalance: 200 }
        ];
        const txns = [
            { type: 'income',   amount: 500, accountId: 'acc1', paid: true },
            { type: 'expense',  amount: 300, accountId: 'acc1', paid: true },
            { type: 'expense',  amount: 999, accountId: 'acc1', paid: false }, // não paga não desconta
            { type: 'transfer', amount: 150, accountId: 'acc1', toAccountId: 'acc2', paid: true }
        ];
        const map = calcAccountBalances(accounts, txns);
        expect(map.get('acc1')).toBe(1050);
        expect(map.get('acc2')).toBe(350);
    });
});
