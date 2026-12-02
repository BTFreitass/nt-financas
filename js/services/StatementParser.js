/**
 * StatementParser — parseia extratos bancários em CSV e extrai texto de PDFs (pdfjs-dist).
 * Aplica regras automáticas de categorização do utilizador quando presentes.
 */
import { DateUtils } from '../utils/DateUtils.js';
import { matchCategorizationRule } from '../models/RuleModel.js';
import { state } from '../state.js';

function readAsText(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload  = e => resolve(e.target.result);
        r.onerror = () => {
            const r2 = new FileReader();
            r2.onload  = e2 => resolve(e2.target.result);
            r2.onerror = () => reject(new Error('Não foi possível ler o ficheiro.'));
            r2.readAsText(file, 'ISO-8859-1');
        };
        r.readAsText(file, 'UTF-8');
    });
}

function readAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload  = e => resolve(e.target.result);
        r.onerror = () => reject(new Error('Não foi possível ler o ficheiro.'));
        r.readAsArrayBuffer(file);
    });
}

export function detectDelimiter(text) {
    const sample = text.split('\n').slice(0, 3).join('\n');
    const sc = (sample.match(/;/g)  || []).length;
    const cm = (sample.match(/,/g)  || []).length;
    const tb = (sample.match(/\t/g) || []).length;
    if (tb >= sc && tb >= cm && tb > 0) return '\t';
    return sc >= cm ? ';' : ',';
}

export function parseRow(line, delim) {
    const result = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') { inQ = !inQ; continue; }
        if (c === delim && !inQ) {
            result.push(cur.trim());
            cur = '';
        } else {
            cur += c;
        }
    }
    result.push(cur.trim());
    return result;
}

function findCol(headers, keywords) {
    const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    for (let i = 0; i < headers.length; i++) {
        const h = norm(headers[i]);
        if (keywords.some(k => h.includes(norm(k)))) return i;
    }
    return -1;
}

export function parseAmount(raw) {
    if (!raw) return 0;
    let s = String(raw).trim()
        .replace(/R\$\s?/g, '')
        .replace(/\s/g, '');
    const neg = s.startsWith('-') || /^\(.*\)$/.test(s);
    s = s.replace(/^-/, '').replace(/[()]/g, '');

    if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) {
        s = s.replace(/\./g, '').replace(',', '.');
    } else {
        s = s.replace(/,/g, '');
    }
    const n = parseFloat(s);
    return isNaN(n) ? 0 : (neg ? -n : n);
}

export function parseDate(raw) {
    if (!raw) return DateUtils.today();
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
    if (br) {
        const yr = br[3].length === 2 ? '20' + br[3] : br[3];
        return `${yr}-${br[2]}-${br[1]}`;
    }

    const noYr = s.match(/^(\d{2})\/(\d{2})$/);
    if (noYr) {
        const yr = new Date().getFullYear();
        return `${yr}-${noYr[2]}-${noYr[1]}`;
    }

    return DateUtils.today();
}

const CAT_RULES = [
    [/mercado|supermercado|carrefour|extra|pao.?de.?acucar|atacadao|assai|hortifruti|feira/i, 'Alimentação'],
    [/restaurante|lanchonete|ifood|rappi|uber.?eat|mc.?donald|burger|pizza|sushi|padaria|cafe|acougue|churrasco|delivery/i, 'Alimentação'],
    [/uber|99pop|cabify|onibus|metro|gasolina|combustivel|shell|ipiranga|br.?dist|estacionamento|taxi|pedagio|brt/i, 'Transporte'],
    [/farmacia|remedio|medico|clinica|hospital|plano.?saude|drogasil|droga|laboratorio|odonto/i, 'Saúde'],
    [/netflix|spotify|amazon|prime|disney|hbo|globoplay|cinema|show|teatro|academia|smart.?fit|jogo|steam/i, 'Lazer'],
    [/aluguel|condominio|energia|agua|internet|gas|tim|claro|vivo|oi|enel|copel|sabesp|luz|reforma|moveis/i, 'Casa'],
    [/curso|livro|escola|faculdade|mensalidade|colegio|wizard|ccaa|unip|descomplica/i, 'Educação'],
    [/roupa|calcado|zara|renner|riachuelo|c.?a|hering|forever|shein|centauro/i, 'Vestuário'],
    [/salario|pagamento|deposito|transferencia.?recebida|receita|renda/i, 'Salário'],
];

export function guessCategory(desc) {
    const d = (desc || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const [re, cat] of CAT_RULES) {
        if (re.test(d)) return cat;
    }
    return 'Outros';
}

export const StatementParser = {
    /** Parseia CSV diretamente a partir de string (facilita testes unitários) */
    parseCSVText(text, bankOverride = '', userRules = null) {
        const delim = detectDelimiter(text);
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) throw new Error('Ficheiro CSV vazio ou inválido.');

        const rawHeaders = parseRow(lines[0], delim);
        const headersLC  = rawHeaders.map(h => h.toLowerCase());

        const dateIdx = findCol(headersLC, ['data', 'date', 'data lancamento', 'dt.lanc', 'dt lanc', 'vencimento', 'data compra', 'data transacao', 'data mov']);
        const descIdx = findCol(headersLC, ['descricao', 'historico', 'estabelecimento', 'title', 'lancamento', 'memo', 'description', 'descr', 'comerciante', 'categoria/descricao', 'descricao do lancamento']);
        const amtIdx  = findCol(headersLC, ['valor', 'amount', 'value', 'debito', 'credito', 'montante', 'valor lancamento', 'val.']);
        const catIdx  = findCol(headersLC, ['categoria', 'category']);
        const bankIdx = findCol(headersLC, ['banco', 'bank', 'instituicao', 'origem']);

        const dIdx = dateIdx !== -1 ? dateIdx : 0;
        const nIdx = descIdx !== -1 ? descIdx : Math.min(1, rawHeaders.length - 1);
        const vIdx = amtIdx  !== -1 ? amtIdx  : rawHeaders.length - 1;

        const rules = userRules ?? state.rules ?? [];
        const items = [];
        for (let i = 1; i < lines.length; i++) {
            const cols = parseRow(lines[i], delim);
            if (cols.length < 2) continue;

            const amount = parseAmount(cols[vIdx] || '');
            if (amount === 0) continue;

            const desc = (cols[nIdx] || '').trim().replace(/^["']+|["']+$/g, '');
            if (!desc) continue;

            const date   = parseDate(cols[dIdx] || '');
            const catRaw = catIdx !== -1 ? (cols[catIdx] || '') : '';
            const bank   = bankOverride || (bankIdx !== -1 ? (cols[bankIdx] || '') : '');
            const rule   = matchCategorizationRule(desc, rules);
            const guessed = guessCategory(catRaw || desc);
            const txType  = rule?.type || (guessed === 'Salário' ? 'income' : 'expense');

            items.push({
                desc,
                amount:   Math.abs(amount),
                date,
                type:     txType,
                category: rule?.category || guessed,
                method:   rule?.method   || 'Cartão',
                bank:     (rule?.bank || bank).trim()
            });
        }

        if (!items.length) {
            throw new Error('Nenhuma transação reconhecida. Verifica se o ficheiro é um extrato válido.');
        }
        return items;
    },

    async parseCSV(file, bankOverride = '') {
        const text = await readAsText(file);
        return this.parseCSVText(text, bankOverride);
    },

    async extractPDFText(file) {
        const pdfjsLib = await import('pdfjs-dist');
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

        const buffer = await readAsArrayBuffer(file);
        const pdf    = await pdfjsLib.getDocument({ data: buffer }).promise;

        let fullText = '';
        for (let p = 1; p <= pdf.numPages; p++) {
            const page    = await pdf.getPage(p);
            const content = await page.getTextContent();
            const byLine  = {};
            content.items.forEach(it => {
                const y = Math.round(it.transform[5]);
                byLine[y] = (byLine[y] || '') + it.str + ' ';
            });
            const lines = Object.entries(byLine)
                .sort((a, b) => b[0] - a[0])
                .map(([, txt]) => txt.trim())
                .filter(Boolean);
            fullText += lines.join('\n') + '\n\n';
        }

        if (!fullText.trim()) {
            throw new Error('O PDF não contém texto extraível (pode ser digitalizado).');
        }
        return fullText.trim();
    }
};
