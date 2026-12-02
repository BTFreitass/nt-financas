/**
 * Firebase Cloud Functions v2 — Proxy seguro para Gemini, Pluggy.ai e Admin Custom Claims.
 *
 * Configure os segredos antes do deploy:
 *   firebase functions:secrets:set GEMINI_API_KEY
 *   firebase functions:secrets:set PLUGGY_CLIENT_ID
 *   firebase functions:secrets:set PLUGGY_CLIENT_SECRET
 *   firebase functions:secrets:set ADMIN_EMAILS_LIST
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

initializeApp();

const REGION = 'southamerica-east1';

const GEMINI_API_KEY      = defineSecret('GEMINI_API_KEY');
const PLUGGY_CLIENT_ID    = defineSecret('PLUGGY_CLIENT_ID');
const PLUGGY_CLIENT_SECRET = defineSecret('PLUGGY_CLIENT_SECRET');
const ADMIN_EMAILS_LIST   = defineSecret('ADMIN_EMAILS_LIST');

/** Proxy seguro para Google Gemini (texto + imagem de cupom fiscal) */
export const geminiProxy = onCall(
  { region: REGION, secrets: [GEMINI_API_KEY], cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Autenticação necessária.');
    }

    const {
      prompt,
      model            = 'gemini-2.5-flash',
      responseMimeType = 'application/json',
      temperature      = 0.1,
      imageBase64      = null,
      imageMimeType    = 'image/jpeg'
    } = request.data || {};

    if (!prompt || typeof prompt !== 'string') {
      throw new HttpsError('invalid-argument', 'Prompt obrigatório.');
    }

    const apiKey = GEMINI_API_KEY.value();
    if (!apiKey) {
      throw new HttpsError('failed-precondition', 'GEMINI_API_KEY não configurada no servidor.');
    }

    const parts = [{ text: prompt.slice(0, 30000) }];
    if (imageBase64) {
      parts.push({ inlineData: { mimeType: imageMimeType, data: imageBase64 } });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType, temperature }
      })
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new HttpsError('internal', errBody?.error?.message || `Gemini HTTP ${res.status}`);
    }

    const json = await res.json();
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return { text };
  }
);

/** Proxy seguro para Pluggy.ai Open Finance */
export const pluggyProxy = onCall(
  { region: REGION, secrets: [PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET], cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Autenticação necessária.');
    }

    const clientId     = PLUGGY_CLIENT_ID.value();
    const clientSecret = PLUGGY_CLIENT_SECRET.value();
    if (!clientId || !clientSecret) {
      throw new HttpsError('failed-precondition', 'Credenciais Pluggy não configuradas no servidor.');
    }

    const BASE = 'https://api.pluggy.ai';
    const authRes = await fetch(`${BASE}/auth`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret })
    });
    if (!authRes.ok) {
      throw new HttpsError('internal', 'Falha na autenticação Pluggy.');
    }
    const { apiKey } = await authRes.json();

    const { action, itemId, accountId, from, to } = request.data || {};
    if (action === 'connectToken') {
      const r = await fetch(`${BASE}/connect_token`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
        body: '{}'
      });
      if (!r.ok) throw new HttpsError('internal', 'Erro ao gerar connect_token.');
      return r.json();
    }

    if (action === 'accounts' && itemId) {
      const r = await fetch(`${BASE}/accounts?itemId=${encodeURIComponent(itemId)}`, {
        headers: { 'X-API-KEY': apiKey }
      });
      if (!r.ok) throw new HttpsError('internal', 'Erro ao listar contas.');
      return r.json();
    }

    if (action === 'transactions' && accountId) {
      const params = new URLSearchParams({ accountId, from: from || '', to: to || '', pageSize: '500' });
      const r = await fetch(`${BASE}/transactions?${params}`, {
        headers: { 'X-API-KEY': apiKey }
      });
      if (!r.ok) throw new HttpsError('internal', 'Erro ao buscar transações.');
      return r.json();
    }

    throw new HttpsError('invalid-argument', 'Ação Pluggy inválida.');
  }
);

/** Atribui Custom Claim `admin: true` caso o e-mail verificado conste na lista server-side */
export const syncAdminClaim = onCall(
  { region: REGION, secrets: [ADMIN_EMAILS_LIST], cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Autenticação necessária.');
    }
    const email = (request.auth.token.email || '').toLowerCase();
    const list  = (ADMIN_EMAILS_LIST.value() || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);

    const isAdmin = Boolean(email && list.includes(email));
    await getAuth().setCustomUserClaims(request.auth.uid, { admin: isAdmin });
    return { isAdmin };
  }
);
