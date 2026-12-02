/**
 * config.example.js — Modelo de configuração para NT Finanças.
 * Copie .env.example para .env.local e preencha suas credenciais.
 * O arquivo js/config.js lê automaticamente as variáveis VITE_* do .env.local.
 */
export const firebaseConfig = {
  apiKey: 'SUA_FIREBASE_API_KEY',
  authDomain: 'seu-projeto.firebaseapp.com',
  projectId: 'seu-projeto',
  storageBucket: 'seu-projeto.firebasestorage.app',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:xxxxxxxxxxxx',
};

export const APP_ID = 'nt-financas';
export const USE_CLOUD_FUNCTIONS = true;
export const geminiConfig = { apiKey: '', model: 'gemini-2.5-flash' };
export const pluggyConfig = { clientId: '', clientSecret: '' };
export const ADMIN_EMAILS = [];
