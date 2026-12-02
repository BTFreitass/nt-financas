/**
 * ReceiptService — upload opcional de comprovantes/notas fiscais para Firebase Storage.
 */
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../firebase.js';
import { APP_ID } from '../config.js';

const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ReceiptService = {
    /**
     * Faz upload de imagem/PDF e devolve URL pública autenticada.
     * @param {string} uid
     * @param {File} file
     * @returns {Promise<string>}
     */
    async upload(uid, file) {
        if (!uid || !file) throw new Error('Ficheiro inválido.');
        if (file.size > MAX_SIZE_BYTES) {
            throw new Error('Comprovante excede o limite de 5 MB.');
        }
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path     = `artifacts/${APP_ID}/users/${uid}/receipts/${Date.now()}_${safeName}`;
        const fileRef  = ref(storage, path);
        await uploadBytes(fileRef, file, { contentType: file.type || 'application/octet-stream' });
        return getDownloadURL(fileRef);
    },

    /** Converte um File de imagem em base64 (sem prefixo data:) para envio ao Gemini */
    fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const res = String(reader.result || '');
                const idx = res.indexOf(',');
                resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = () => reject(new Error('Erro ao ler imagem.'));
            reader.readAsDataURL(file);
        });
    }
};
