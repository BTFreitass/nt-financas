/**
 * config.js — Configuração central do NT Finanças.
 * Lê variáveis de ambiente do Vite (.env.local) sem hardcode de segredos.
 */
import { DateUtils } from './utils/DateUtils.js';

const env = import.meta.env || {};

export const APP_ID = env.VITE_APP_ID || 'nt-financas';

/** Mês corrente no fuso local (YYYY-MM) */
export const currentMonthKey = DateUtils.currentMonth();

export const firebaseConfig = {
  apiKey:            env.VITE_FIREBASE_API_KEY            || 'demo-api-key',
  authDomain:        env.VITE_FIREBASE_AUTH_DOMAIN        || 'demo-nt-financas.firebaseapp.com',
  projectId:         env.VITE_FIREBASE_PROJECT_ID         || 'demo-nt-financas',
  storageBucket:     env.VITE_FIREBASE_STORAGE_BUCKET     || 'demo-nt-financas.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
  appId:             env.VITE_FIREBASE_APP_ID             || '1:000000000000:web:demo',
};

/** Usa Cloud Functions como proxy seguro quando habilitado */
export const USE_CLOUD_FUNCTIONS = env.VITE_USE_CLOUD_FUNCTIONS === 'true';

/** Configuração Gemini (em produção use Cloud Functions geminiProxy) */
export const geminiConfig = {
  apiKey: env.VITE_GEMINI_API_KEY || '',
  model:  env.VITE_GEMINI_MODEL   || 'gemini-2.5-flash',
};

/** Configuração Pluggy Open Finance (em produção use Cloud Functions pluggyProxy) */
export const pluggyConfig = {
  clientId:     env.VITE_PLUGGY_CLIENT_ID     || '',
  clientSecret: env.VITE_PLUGGY_CLIENT_SECRET || '',
};

/** E-mails de admin para fallback visual (autorização real via Firebase Custom Claims) */
export const ADMIN_EMAILS = (env.VITE_ADMIN_EMAILS || '')
  .split(',')
  .map(e => e.trim().toLowerCase())
  .filter(Boolean);

/** Categorias padrão de despesas */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Alimentação',
  'Transporte',
  'Saúde',
  'Lazer',
  'Casa',
  'Educação',
  'Vestuário',
  'Serviços',
  'Outros',
];

/** Categorias padrão de receitas */
export const DEFAULT_INCOME_CATEGORIES = [
  'Salário',
  'Freelance',
  'Investimentos',
  'Reembolso',
  'Vendas',
  'Outros',
];

/** Retrocompatibilidade: lista combinada incluindo 'Receita' */
export const DEFAULT_CATEGORIES = [
  'Receita',
  ...DEFAULT_EXPENSE_CATEGORIES,
];

/** Formas de pagamento padrão */
export const DEFAULT_METHODS = [
  'Dinheiro/Pix',
  'Cartão Débito',
  'Cartão',
  'Boleto',
];
