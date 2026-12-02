import { describe, it, expect } from 'vitest';
import { validateDoc, formatDoc, validateEmail, validatePhone, validateBirthdate } from '../js/services/validators.js';
import { esc, getTxType, isIncome, isExpense, isTransfer, sha256Hex } from '../js/utils/sanitize.js';

describe('validators', () => {
    it('valida e formata CPF válido e rejeita inválidos', () => {
        const res = validateDoc('52998224725');
        expect(res.valid).toBe(true);
        expect(res.type).toBe('CPF');
        expect(formatDoc(res.digits, res.type)).toBe('529.982.247-25');

        expect(validateDoc('11111111111').valid).toBe(false);
        expect(validateDoc('52998224726').valid).toBe(false);
    });

    it('valida e formata CNPJ válido e rejeita inválidos', () => {
        const res = validateDoc('11.222.333/0001-81');
        expect(res.valid).toBe(true);
        expect(res.type).toBe('CNPJ');
        expect(formatDoc(res.digits, res.type)).toBe('11.222.333/0001-81');

        expect(validateDoc('11.222.333/0001-82').valid).toBe(false);
    });

    it('valida e-mail, telefone e data de nascimento', () => {
        expect(validateEmail('user@example.com')).toBe(true);
        expect(validateEmail('invalido@')).toBe(false);
        expect(validatePhone('(11) 99999-8888')).toBe(true);
        expect(validatePhone('12345')).toBe(false);
        expect(validateBirthdate('1995-05-15')).toBe(true);
        expect(validateBirthdate('2099-01-01')).toBe(false);
    });
});

describe('sanitize & tx type helpers', () => {
    it('escapa caracteres HTML perigosos contra XSS', () => {
        expect(esc('<script>alert("xss")</script>')).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
        expect(esc("O'Connor & Co")).toBe('O&#39;Connor &amp; Co');
    });

    it('mantém retrocompatibilidade de tipo com category === Receita', () => {
        expect(getTxType({ category: 'Receita' })).toBe('income');
        expect(isIncome({ category: 'Receita' })).toBe(true);
        expect(getTxType({ type: 'income', category: 'Salário' })).toBe('income');
        expect(isExpense({ category: 'Alimentação' })).toBe(true);
        expect(isTransfer({ type: 'transfer', category: 'Transferência' })).toBe(true);
    });

    it('gera hash determinístico SHA-256', async () => {
        const h1 = await sha256Hex('1234');
        const h2 = await sha256Hex('1234');
        const h3 = await sha256Hex('4321');
        expect(h1).toBe(h2);
        expect(h1).not.toBe(h3);
    });
});
