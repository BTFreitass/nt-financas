import { describe, it, expect, vi } from 'vitest';

vi.mock('../js/firebase.js', () => ({ db: {}, auth: {}, storage: {}, functions: {} }));

import { matchCategorizationRule } from '../js/models/RuleModel.js';
import { flagDuplicates } from '../js/services/DeduplicationService.js';
import { buildMonthCalendarEvents } from '../js/views/CalendarView.js';

describe('RuleModel matcher', () => {
    it('encontra regra ignorando acentos e maiúsculas', () => {
        const rules = [
            { pattern: 'farmacia', category: 'Saúde', method: 'Cartão', bank: 'Nubank', type: 'expense' },
            { pattern: 'uber',     category: 'Transporte', method: 'Cartão', bank: '', type: 'expense' }
        ];
        expect(matchCategorizationRule('FARMÁCIA SÃO PAULO', rules)?.category).toBe('Saúde');
        expect(matchCategorizationRule('Uber *Trip 123', rules)?.category).toBe('Transporte');
        expect(matchCategorizationRule('Restaurante XYZ', rules)).toBeNull();
    });
});

describe('DeduplicationService', () => {
    it('marca possíveis duplicatas pela data (±1 dia), valor e descrição', () => {
        const existing = [
            { id: 'tx1', desc: 'Mercado Assai', amount: 150.00, date: '2026-05-10' },
            { id: 'tx2', desc: 'Netflix',       amount: 45.90,  date: '2026-05-05' }
        ];
        const incoming = [
            { desc: 'MERCADO ASSAI LTDA', amount: 150.00, date: '2026-05-11' }, // duplicata (1 dia, mesmo valor, desc similar)
            { desc: 'Posto Shell',        amount: 200.00, date: '2026-05-11' }, // nova
            { desc: 'Netflix',            amount: 45.90,  date: '2026-05-20' }  // data longe -> não duplicata
        ];

        const flagged = flagDuplicates(incoming, existing);
        expect(flagged[0].isDuplicate).toBe(true);
        expect(flagged[0].duplicateOf).toBe('tx1');
        expect(flagged[1].isDuplicate).toBe(false);
        expect(flagged[2].isDuplicate).toBe(false);
    });
});

describe('CalendarView events', () => {
    it('reúne faturas de cartão, assinaturas, empréstimos e boletos pendentes do mês', () => {
        const events = buildMonthCalendarEvents('2026-05', {
            cards: [{ bankName: 'Nubank', closingDay: 15, dueDay: 22 }],
            subscriptions: [{ id: 's1', desc: 'Spotify', amount: 21.9, dayOfMonth: 10, active: true }],
            loans: [{ id: 'l1', debtor: 'João', amount: 500, installments: 1, paymentDay: 15, direction: 'lent', paidMonths: [] }],
            transactions: [
                { id: 't1', desc: 'Conta Luz', amount: 180, monthKey: '2026-05', date: '2026-05-18', method: 'Boleto', paid: false, type: 'expense' }
            ]
        });

        expect(events.map(e => e.kind)).toEqual(['sub', 'loan', 'bill', 'card']);
        expect(events[0].day).toBe(10);
        expect(events[3].title).toContain('Nubank');
    });
});
