import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { firebaseConfig } from './config.js';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app, 'southamerica-east1');

// Conecta aos emuladores quando rodando localmente (desative com VITE_USE_EMULATORS=false)
const useEmulators = (import.meta.env?.VITE_USE_EMULATORS ?? 'true') !== 'false';
if (
  typeof location !== 'undefined' &&
  useEmulators &&
  (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
) {
  try {
    connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, 'localhost', 8080);
    connectStorageEmulator(storage, 'localhost', 9199);
    connectFunctionsEmulator(functions, 'localhost', 5001);
  } catch (_) {
    // Evita erro se emulador já estiver conectado em HMR
  }
}
