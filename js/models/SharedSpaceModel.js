/**
 * SharedSpaceModel — cria e gere espaços partilhados no Firestore.
 * Path: artifacts/{APP_ID}/sharedSpaces/{spaceId}/info/meta
 * Máximo de 2 membros por espaço.
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

const getSpaceRef = (spaceId) =>
    doc(db, 'artifacts', APP_ID, 'sharedSpaces', spaceId, 'info', 'meta');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I para legibilidade

export const SharedSpaceModel = {
    /** Gera código criptograficamente aleatório de 8 caracteres */
    generateCode() {
        const bytes = new Uint8Array(8);
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
            crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        return Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join('');
    },

    async create(uid, userName) {
        const spaceId = this.generateCode();
        await setDoc(getSpaceRef(spaceId), {
            createdBy:   uid,
            members:     [uid],
            memberNames: { [uid]: userName || 'Utilizador' },
            createdAt:   new Date().toISOString()
        });
        return spaceId;
    },

    async join(uid, spaceId, userName) {
        const ref  = getSpaceRef(spaceId);
        const snap = await getDoc(ref);
        if (!snap.exists()) throw new Error('Código inválido. Verifica com quem partilhou.');

        const data    = snap.data();
        const members = Array.isArray(data.members) ? [...data.members] : [];

        if (members.length >= 2 && !members.includes(uid)) {
            throw new Error('Este espaço já tem 2 membros.');
        }

        if (!members.includes(uid)) members.push(uid);

        const update = { members };
        update[`memberNames.${uid}`] = userName || 'Utilizador';
        await updateDoc(ref, update);

        return spaceId;
    },

    async get(spaceId) {
        const snap = await getDoc(getSpaceRef(spaceId));
        return snap.exists() ? { id: spaceId, ...snap.data() } : null;
    }
};
