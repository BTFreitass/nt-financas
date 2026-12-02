import { describe, it, expect } from 'vitest';
import { DateUtils } from '../js/utils/DateUtils.js';

describe('DateUtils', () => {
    it('formata datas locais sem deslize de UTC', () => {
        const d = new Date(2026, 11, 2, 23, 45, 0); // 2026-12-02 23:45 local
        expect(DateUtils.formatLocalISO(d)).toBe('2026-12-02');
        expect(DateUtils.formatLocalMonth(d)).toBe('2026-12');
    });

    it('adiciona e subtrai meses corretamente incluindo virada de ano', () => {
        expect(DateUtils.addMonths('2026-01', -1)).toBe('2025-12');
        expect(DateUtils.addMonths('2026-12', 1)).toBe('2027-01');
        expect(DateUtils.addMonths('2026-06', 3)).toBe('2026-09');
    });

    it('converte formatos BR e ISO', () => {
        expect(DateUtils.toISO('15/03/2026')).toBe('2026-03-15');
        expect(DateUtils.toISO('5/3/26')).toBe('2026-03-05');
        expect(DateUtils.toBR('2026-03-15')).toBe('15/03/2026');
        expect(DateUtils.toShortBR('2026-03-15')).toBe('15/03');
    });

    it('calcula monthsBetween, dateForDay (clamp) e daysBetween', () => {
        expect(DateUtils.monthsBetween('2026-01-10', '2026-03-10')).toBe(3);
        expect(DateUtils.dateForDay('2026-02', 31)).toBe('2026-02-28');
        expect(DateUtils.dateForDay('2024-02', 31)).toBe('2024-02-29');
        expect(DateUtils.daysBetween('2026-05-01', '2026-05-08')).toBe(7);
    });
});
