/**
 * AdminModel — registo de utilizadores, índice privado de CPF (SHA-256) e leitura global para admin.
 */
import { db } from '../firebase.js';
import { APP_ID } from '../config.js';
import { sha256Hex } from '../utils/sanitize.js';
import {
    collection, doc, setDoc, getDoc, getDocs
} from 'firebase/firestore';

const registryRef     = () => collection(db, 'artifacts', APP_ID, 'registry');
const userRegistryRef = (uid) => doc(db, 'artifacts', APP_ID, 'registry', uid);
const cpfIndexRef     = (cpfHash) => doc(db, 'artifacts', APP_ID, 'cpfIndex', cpfHash);

export const AdminModel = {
    async saveUser(uid, { name, email, cpf }) {
        const payload = {
            uid,
            name:      name  || 'Utilizador',
            email:     email || '',
            lastLogin: new Date().toISOString()
        };
        if (cpf) payload.cpf = cpf;
        await setDoc(userRegistryRef(uid), payload, { merge: true });
    },

    async registerUser(uid, { name, email, cpf }) {
        const payload = {
            uid,
            name:      name  || 'Utilizador',
            email:     email || '',
            createdAt: new Date().toISOString(),
            lastLogin: new Date().toISOString()
        };
        if (cpf) {
            payload.cpf = cpf;
            await this.claimCpf(uid, cpf);
        }
        await setDoc(userRegistryRef(uid), payload, { merge: true });
    },

    async getAllUsers() {
        const snap = await getDocs(registryRef());
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    /**
     * Verifica unicidade de CPF via índice com hash SHA-256 (sem listar a coleção registry).
     * @param {string} cpf
     * @param {string|null} currentUid - ignora se pertencer ao próprio usuário
     * @returns {Promise<boolean>}
     */
    async isCpfTaken(cpf, currentUid = null) {
        if (!cpf) return false;
        const digits  = cpf.replace(/\D/g, '');
        if (!digits) return false;
        const cpfHash = await sha256Hex(digits);
        try {
            const snap = await getDoc(cpfIndexRef(cpfHash));
            if (!snap.exists()) return false;
            return currentUid ? snap.data().uid !== currentUid : true;
        } catch (_) {
            return false;
        }
    },

    /** Reserva o hash do CPF para o uid */
    async claimCpf(uid, cpf) {
        const digits = (cpf || '').replace(/\D/g, '');
        if (!digits || !uid) return;
        const cpfHash = await sha256Hex(digits);
        await setDoc(cpfIndexRef(cpfHash), {
            uid,
            createdAt: new Date().toISOString()
        }, { merge: true });
    }
};
