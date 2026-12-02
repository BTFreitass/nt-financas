/**
 * GeminiClient — cliente unificado para chamadas ao Google Gemini.
 * Suporta:
 *  - Modo Proxy seguro via Firebase Cloud Functions (geminiProxy) em produção
 *  - Fallback directo via VITE_GEMINI_API_KEY em desenvolvimento local
 *  - Conteúdo multimodal (texto + imagem de cupom fiscal)
 */
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';
import { geminiConfig, USE_CLOUD_FUNCTIONS } from '../config.js';

export const GeminiClient = {
    /**
     * Envia um prompt (e imagem opcional em base64) para o Gemini e devolve o texto bruto.
     * @param {{ prompt: string, responseMimeType?: string, temperature?: number, imageBase64?: string, imageMimeType?: string }} opts
     * @returns {Promise<string>}
     */
    async generate({
        prompt,
        responseMimeType = 'application/json',
        temperature      = 0.1,
        imageBase64      = null,
        imageMimeType    = 'image/jpeg'
    }) {
        const model = geminiConfig.model || 'gemini-2.5-flash';

        // 1. Modo Proxy seguro (Cloud Function)
        if (USE_CLOUD_FUNCTIONS && !geminiConfig.apiKey) {
            try {
                const fn = httpsCallable(functions, 'geminiProxy');
                const res = await fn({ prompt, model, responseMimeType, temperature, imageBase64, imageMimeType });
                const text = res?.data?.text || '';
                if (!text) throw Object.assign(new Error('Gemini retornou resposta vazia.'), { code: 'BLOCKED' });
                return text;
            } catch (err) {
                throw Object.assign(new Error(err?.message || 'Erro no proxy Gemini.'), {
                    code: err?.code || 'PROXY_ERROR'
                });
            }
        }

        // 2. Fallback directo (desenvolvimento local)
        if (!geminiConfig.apiKey) {
            throw Object.assign(
                new Error('Chave Gemini não configurada. Configura Cloud Functions ou VITE_GEMINI_API_KEY em .env.local.'),
                { code: 'NO_KEY' }
            );
        }

        const parts = [{ text: prompt }];
        if (imageBase64) {
            parts.push({
                inlineData: {
                    mimeType: imageMimeType,
                    data: imageBase64
                }
            });
        }

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiConfig.apiKey}`;
        let response;
        try {
            response = await fetch(url, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts }],
                    generationConfig: { responseMimeType, temperature }
                })
            });
        } catch (fetchErr) {
            throw Object.assign(new Error(fetchErr.message || 'Falha de rede'), { code: 'NETWORK' });
        }

        if (!response.ok) {
            const errBody = await response.json().catch(() => ({}));
            throw Object.assign(new Error(errBody?.error?.message || `HTTP ${response.status}`), {
                code:      response.status,
                apiStatus: errBody?.error?.status || ''
            });
        }

        const res = await response.json();
        const raw = res.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!raw) {
            const reason = res.candidates?.[0]?.finishReason || 'UNKNOWN';
            throw Object.assign(new Error(`Gemini bloqueou a resposta (${reason}).`), { code: 'BLOCKED' });
        }
        return raw;
    },

    /** Faz parse seguro de JSON retornado pelo modelo (com fallback para bloco {...}) */
    parseJSON(raw) {
        try {
            return JSON.parse(raw);
        } catch {
            const match = raw.match(/\{[\s\S]*\}/);
            if (match) return JSON.parse(match[0]);
            throw new Error('Resposta da IA não é JSON válido');
        }
    }
};
