/**
 * OpenFinanceService — camada de acesso à API REST do Pluggy.ai.
 * Suporta modo Proxy seguro via Cloud Functions (pluggyProxy) e fallback dev local.
 */
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';
import { pluggyConfig, USE_CLOUD_FUNCTIONS } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import { matchCategorizationRule } from '../models/RuleModel.js';
import { state } from '../state.js';

const BASE = 'https://api.pluggy.ai';

const CAT_MAP = {
    'FOOD_AND_BEVERAGE':        'Alimentação',
    'GROCERIES':                'Alimentação',
    'RESTAURANTS':              'Alimentação',
    'TRANSPORT':                'Transporte',
    'AUTOMOTIVE':               'Transporte',
    'HEALTH_AND_WELLNESS':      'Saúde',
    'PHARMACY':                 'Saúde',
    'ENTERTAINMENT':            'Lazer',
    'TRAVEL':                   'Lazer',
    'HOME_AND_GARDEN':          'Casa',
    'UTILITIES':                'Casa',
    'EDUCATION':                'Educação',
    'CLOTHING_AND_ACCESSORIES': 'Vestuário',
    'SERVICES':                 'Serviços',
    'INCOME':                   'Salário',
    'SALARY':                   'Salário',
};

const METHOD_MAP = {
    'DEBIT':  'Cartão Débito',
    'CREDIT': 'Cartão',
    'PIX':    'Dinheiro/Pix',
    'TED':    'Dinheiro/Pix',
    'DOC':    'Dinheiro/Pix',
    'BOLETO': 'Boleto',
};

export const OpenFinanceService = {
    _apiKey: null,

    _useProxy() {
        return USE_CLOUD_FUNCTIONS && (!pluggyConfig.clientId || !pluggyConfig.clientSecret);
    },

    async _authenticate() {
        if (this._apiKey) return this._apiKey;
        if (!pluggyConfig.clientId || !pluggyConfig.clientSecret) {
            throw new Error('Credenciais Pluggy não configuradas. Configura Cloud Functions ou VITE_PLUGGY_* em .env.local.');
        }
        const res = await fetch(`${BASE}/auth`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ clientId: pluggyConfig.clientId, clientSecret: pluggyConfig.clientSecret })
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error('Autenticação Pluggy falhou: ' + (err.message || res.status));
        }
        const data   = await res.json();
        this._apiKey = data.apiKey;
        return this._apiKey;
    },

    async getConnectToken() {
        if (this._useProxy()) {
            const fn  = httpsCallable(functions, 'pluggyProxy');
            const res = await fn({ action: 'connectToken' });
            return res.data.accessToken;
        }
        const apiKey = await this._authenticate();
        const res    = await fetch(`${BASE}/connect_token`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
            body:    JSON.stringify({})
        });
        if (!res.ok) throw new Error('Erro ao gerar token de conexão Pluggy.');
        const data = await res.json();
        return data.accessToken;
    },

    async getAccounts(itemId) {
        if (this._useProxy()) {
            const fn  = httpsCallable(functions, 'pluggyProxy');
            const res = await fn({ action: 'accounts', itemId });
            return res.data.results || [];
        }
        const apiKey = await this._authenticate();
        const res    = await fetch(`${BASE}/accounts?itemId=${encodeURIComponent(itemId)}`, {
            headers: { 'X-API-KEY': apiKey }
        });
        if (!res.ok) throw new Error('Erro ao listar contas.');
        const data = await res.json();
        return data.results || [];
    },

    async getTransactions(accountId, from, to) {
        if (this._useProxy()) {
            const fn  = httpsCallable(functions, 'pluggyProxy');
            const res = await fn({ action: 'transactions', accountId, from, to });
            return res.data.results || [];
        }
        const apiKey = await this._authenticate();
        const params = new URLSearchParams({ accountId, from, to, pageSize: '500' });
        const res    = await fetch(`${BASE}/transactions?${params}`, {
            headers: { 'X-API-KEY': apiKey }
        });
        if (!res.ok) throw new Error('Erro ao buscar transações.');
        const data = await res.json();
        return data.results || [];
    },

    normalize(t, bankName = '') {
        const desc     = t.description || t.descriptionRaw || 'Transação';
        const isCredit = t.type === 'CREDIT' || t.creditData != null;
        const rule     = matchCategorizationRule(desc, state.rules);
        const txType   = rule?.type || (isCredit ? 'income' : 'expense');
        const category = rule?.category || (isCredit ? 'Salário' : (CAT_MAP[t.category] || 'Outros'));
        const method   = rule?.method   || METHOD_MAP[t.paymentData?.paymentMethod] || 'Dinheiro/Pix';
        const amount   = Math.abs(parseFloat(t.amount) || 0);
        const date     = t.date ? String(t.date).slice(0, 10) : DateUtils.today();
        const monthKey = DateUtils.toMonthKey(date);

        return {
            desc,
            amount,
            type:     txType,
            category,
            method,
            bank:     rule?.bank || bankName,
            date,
            monthKey,
            paid:     true,
            clientId: ''
        };
    }
};
