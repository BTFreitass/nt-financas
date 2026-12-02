import { describe, it, expect } from 'vitest';
import { StatementParser, detectDelimiter, parseAmount, parseDate, guessCategory } from '../js/services/StatementParser.js';

describe('StatementParser', () => {
    it('detecta delimitadores ponto-e-vírgula e vírgula', () => {
        expect(detectDelimiter('Data;Descricao;Valor\n01/05/2026;Mercado;150,00')).toBe(';');
        expect(detectDelimiter('date,title,amount\n2026-05-01,Uber,25.50')).toBe(',');
    });

    it('converte valores BR e US corretamente', () => {
        expect(parseAmount('R$ 1.234,56')).toBe(1234.56);
        expect(parseAmount('-45,90')).toBe(-45.9);
        expect(parseAmount('199.99')).toBe(199.99);
        expect(parseAmount('(80,00)')).toBe(-80);
    });

    it('converte datas em múltiplos formatos', () => {
        expect(parseDate('2026-05-12')).toBe('2026-05-12');
        expect(parseDate('12/05/2026')).toBe('2026-05-12');
        expect(parseDate('12/05/26')).toBe('2026-05-12');
    });

    it('parseia CSV completo e aplica regras personalizadas do utilizador', () => {
        const csv = [
            'Data;Descrição;Valor',
            '10/05/2026;UBER TRIP;-32,50',
            '11/05/2026;Padaria Central;-18,00',
            '12/05/2026;Salario Empresa;5.000,00'
        ].join('\n');

        const rules = [{ pattern: 'padaria', category: 'Alimentação', method: 'Cartão Débito', bank: 'Inter', type: 'expense' }];
        const items = StatementParser.parseCSVText(csv, 'Nubank', rules);

        expect(items).toHaveLength(3);
        expect(items[0]).toMatchObject({ desc: 'UBER TRIP', amount: 32.5, category: 'Transporte', bank: 'Nubank' });
        expect(items[1]).toMatchObject({ desc: 'Padaria Central', amount: 18, category: 'Alimentação', method: 'Cartão Débito', bank: 'Inter' });
        expect(items[2]).toMatchObject({ desc: 'Salario Empresa', amount: 5000, type: 'income', category: 'Salário' });
    });

    it('classifica categorias conhecidas via regex', () => {
        expect(guessCategory('IFOOD *RESTAURANTE')).toBe('Alimentação');
        expect(guessCategory('DROGASIL FARMACIA')).toBe('Saúde');
        expect(guessCategory('NETFLIX.COM')).toBe('Lazer');
    });
});
