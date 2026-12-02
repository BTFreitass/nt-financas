/**
 * AuthController — autenticação Firebase (email/pass, Google), PIN com hash SHA-256,
 * perfil, backup/restauração JSON/CSV, metas de gastos e gestão de métodos de pagamento.
 */
import { auth } from '../firebase.js';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_METHODS } from '../config.js';
import { TransactionModel } from '../models/TransactionModel.js';
import {
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithRedirect,
    getRedirectResult,
    sendPasswordResetEmail,
    setPersistence,
    browserLocalPersistence,
    updateEmail,
    updatePassword,
    reauthenticateWithCredential,
    reauthenticateWithPopup,
    EmailAuthProvider,
    deleteUser
} from 'firebase/auth';
import { UserModel }  from '../models/UserModel.js';
import { AdminModel } from '../models/AdminModel.js';
import { LogModel }   from '../models/LogModel.js';
import { state }      from '../state.js';
import { ModalView }  from '../views/ModalView.js';
import { ExportUtils } from '../utils/ExportUtils.js';
import { DateUtils }  from '../utils/DateUtils.js';
import { esc, sha256Hex } from '../utils/sanitize.js';
import { validateDoc, validateEmail, validatePhone, validateBirthdate } from '../services/validators.js';

const maskCpf = (v) => v.replace(/\D/g, '').slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');

const maskPhone = (v) => {
    const d = v.replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2)  return d.replace(/(\d{0,2})/, '($1');
    if (d.length <= 7)  return d.replace(/(\d{2})(\d+)/, '($1) $2');
    if (d.length <= 10) return d.replace(/(\d{2})(\d{4})(\d+)/, '($1) $2-$3');
    return d.replace(/(\d{2})(\d{5})(\d+)/, '($1) $2-$3');
};

export class AuthController {
    constructor({ onLogin, onLogout, onMethodsChange } = {}) {
        this.onLogin         = onLogin;
        this.onLogout        = onLogout;
        this.onMethodsChange = onMethodsChange;
        this._profilePinHash = '';
        this._legacyPin      = '';
        this._profileName    = '';
        this._googleProvider = new GoogleAuthProvider();
    }

    async init() {
        try { await setPersistence(auth, browserLocalPersistence); } catch (_) {}

        try {
            const result = await getRedirectResult(auth);
            if (result?.user) {
                const user  = result.user;
                const prefs = await UserModel.getPrefs(user.uid);
                if (!prefs?.userName) {
                    const name = user.displayName || user.email?.split('@')[0] || 'Utilizador';
                    await UserModel.savePrefs(user.uid, {
                        userName: name, appPassword: '', appPinHash: '', lgpdConsent: true,
                        createdAt: new Date().toISOString()
                    });
                }
                this._skipNextLoginLog = true;
                await LogModel.write('user_login_google', user.uid, {
                    email: user.email || '', name: user.displayName || ''
                });
            }
        } catch (_) {}

        this._setupBirthdateLimits();
        this._bindAuthForm();
        this._bindGoogleLogin();
        this._bindForgotPassword();
        this._bindLockScreen();
        this._bindProfileModal();
        this._bindSidebarBudgetForm();

        onAuthStateChanged(auth, async (user) => {
            if (user) {
                state.currentUser = user;
                document.getElementById('auth-screen')?.classList.add('hidden');
                const idEl = document.getElementById('user-id-display');
                if (idEl) idEl.innerText = `ID: ${user.uid.slice(0, 8)}`;
                await this._loadProfile(user.uid);
                try {
                    await AdminModel.saveUser(user.uid, {
                        name:  state.userName || user.displayName || '',
                        email: user.email || ''
                    });
                } catch (_) {}
                if (this.onLogin) this.onLogin(user);
                if (!this._skipNextLoginLog) {
                    const method = user.providerData?.[0]?.providerId === 'google.com'
                        ? 'user_login_google' : 'user_login_email';
                    LogModel.write(method, user.uid, {
                        email: user.email || '',
                        name:  state.userName || user.displayName || ''
                    });
                }
                this._skipNextLoginLog = false;
            } else {
                state.currentUser = null;
                document.getElementById('auth-screen')?.classList.remove('hidden');
                document.getElementById('main-interface')?.classList.add('hidden');
                if (this.onLogout) this.onLogout();
            }
        });
    }

    _toggleFieldError(id, isValid) {
        document.getElementById(id)?.classList.toggle('input-error', !isValid);
    }

    _bindFieldValidation(id, validatorFn) {
        const el = document.getElementById(id);
        if (!el) return;
        const check = () => this._toggleFieldError(id, validatorFn(el.value));
        el.addEventListener('blur', check);
        el.addEventListener('input', () => { if (el.classList.contains('input-error')) check(); });
    }

    _bindMaskAndValidation(id, maskFn, validatorFn) {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', (e) => {
            e.target.value = maskFn(e.target.value);
            if (el.classList.contains('input-error')) this._toggleFieldError(id, validatorFn(el.value));
        });
        el.addEventListener('blur', () => this._toggleFieldError(id, validatorFn(el.value)));
    }

    _setupBirthdateLimits() {
        const today = DateUtils.today();
        document.getElementById('auth-birthdate')?.setAttribute('max', today);
        document.getElementById('profile-birthdate-input')?.setAttribute('max', today);
    }

    _bindAuthForm() {
        let authMode = 'login';
        const mainBtn   = document.getElementById('auth-main-btn');
        const toggleBtn = document.getElementById('auth-toggle-btn');
        const nameGroup = document.getElementById('register-name-group');
        const lgpdGroup = document.getElementById('register-lgpd-group');

        this._bindMaskAndValidation('auth-cpf', maskCpf, v => !!v.trim() && validateDoc(v).valid);
        this._bindMaskAndValidation('auth-phone', maskPhone, v => !v.trim() || validatePhone(v));
        this._bindFieldValidation('auth-birthdate', v => !!v && validateBirthdate(v));
        this._bindFieldValidation('auth-email', v => !v.trim() || validateEmail(v.trim()));
        this._bindFieldValidation('auth-password', v => !v || v.length >= 6);

        document.getElementById('btn-open-terms')?.addEventListener('click', () => {
            const termsText = document.querySelector('#register-lgpd-group .terms-text')?.innerHTML
                || 'Consulte os Termos de Uso e Política de Privacidade no formulário de registo.';
            ModalView.openConfirmModal({
                title:        'Termos de Uso e Política de Privacidade',
                htmlMessage:  `<div class="text-xs text-slate-600 leading-relaxed max-h-80 overflow-y-auto pr-1 text-left">${termsText}</div>`,
                confirmLabel: 'Fechar',
                confirmClass: 'w-full py-4 bg-indigo-600 text-white font-bold rounded-2xl transition hover:bg-indigo-700',
                onConfirm:    () => {}
            });
        });

        if (toggleBtn) {
            toggleBtn.onclick = () => {
                authMode = authMode === 'login' ? 'register' : 'login';
                const isLogin = authMode === 'login';
                const title    = document.getElementById('auth-title');
                const subtitle = document.getElementById('auth-subtitle');
                if (title)    title.innerText    = isLogin ? 'NT Finanças' : 'Criar Conta';
                if (subtitle) subtitle.innerText = isLogin
                    ? 'Inicia sessão para aceder ao teu painel.'
                    : 'Preenche os teus dados para começar.';
                if (mainBtn)  mainBtn.innerText  = isLogin ? 'Entrar no Sistema' : 'Criar Minha Conta';
                toggleBtn.innerText = isLogin
                    ? 'Ainda não tens conta? Regista-te agora'
                    : 'Já tens conta? Entra aqui';
                nameGroup?.classList.toggle('hidden', isLogin);
                lgpdGroup?.classList.toggle('hidden', isLogin);
            };
        }

        if (mainBtn) {
            mainBtn.onclick = async () => {
                const email    = document.getElementById('auth-email')?.value?.trim();
                const password = document.getElementById('auth-password')?.value?.trim();
                const name     = document.getElementById('auth-name')?.value?.trim();

                if (!email || !password) return ModalView.showToast('Por favor, preenche o e-mail e a palavra-passe.', 'error');
                if (!validateEmail(email)) {
                    this._toggleFieldError('auth-email', false);
                    return ModalView.showToast('Indica um e-mail válido.', 'error');
                }

                let cpf = '', phone = '', birthdate = '';
                if (authMode === 'register') {
                    if (!name) return ModalView.showToast('Por favor, indica o teu nome.', 'error');
                    if (password.length < 6) {
                        this._toggleFieldError('auth-password', false);
                        return ModalView.showToast('A palavra-passe deve ter pelo menos 6 caracteres.', 'error');
                    }

                    cpf       = document.getElementById('auth-cpf')?.value?.trim() || '';
                    phone     = document.getElementById('auth-phone')?.value?.trim() || '';
                    birthdate = document.getElementById('auth-birthdate')?.value || '';

                    if (!cpf || !validateDoc(cpf).valid) {
                        this._toggleFieldError('auth-cpf', false);
                        return ModalView.showToast('CPF inválido. Verifica os dígitos.', 'error');
                    }
                    if (phone && !validatePhone(phone)) {
                        this._toggleFieldError('auth-phone', false);
                        return ModalView.showToast('Telefone inválido. Indica o DDD + número.', 'error');
                    }
                    if (!birthdate || !validateBirthdate(birthdate)) {
                        this._toggleFieldError('auth-birthdate', false);
                        return ModalView.showToast('Data de nascimento inválida.', 'error');
                    }
                    const lgpdChk = document.getElementById('lgpd-consent-check');
                    if (lgpdChk && !lgpdChk.checked) {
                        return ModalView.showToast('Aceita os termos de privacidade (LGPD) para continuar.', 'error');
                    }
                }

                mainBtn.disabled  = true;
                const original    = mainBtn.innerText;
                mainBtn.innerText = 'A processar...';

                try {
                    if (authMode === 'login') {
                        await signInWithEmailAndPassword(auth, email, password);
                    } else {
                        const cred = await createUserWithEmailAndPassword(auth, email, password);
                        this._skipNextLoginLog = true;

                        if (await AdminModel.isCpfTaken(cpf, cred.user.uid)) {
                            await deleteUser(cred.user);
                            this._toggleFieldError('auth-cpf', false);
                            return ModalView.showToast('Este CPF já está associado a outra conta.', 'error');
                        }

                        await UserModel.savePrefs(cred.user.uid, {
                            userName:      name,
                            appPassword:   '',
                            appPinHash:    '',
                            lgpdConsent:   true,
                            lgpdConsentAt: new Date().toISOString(),
                            cpf,
                            phone,
                            birthdate,
                            createdAt:     new Date().toISOString()
                        });
                        try { await AdminModel.registerUser(cred.user.uid, { name, email, cpf }); } catch (_) {}
                        LogModel.write('user_registered', cred.user.uid, { email, name });
                        ModalView.showToast(`Bem-vindo, ${name}! Conta criada com sucesso!`, 'success');
                    }
                } catch (err) {
                    console.error('Firebase Auth Error:', err.code, err.message);
                    const msgs = {
                        'auth/invalid-credential':  'E-mail ou palavra-passe incorretos.',
                        'auth/user-not-found':      'Utilizador não encontrado.',
                        'auth/wrong-password':      'Palavra-passe incorreta.',
                        'auth/email-already-in-use': 'Este e-mail já está registado. Tenta fazer login.',
                        'auth/weak-password':       'A senha precisa de pelo menos 6 caracteres.',
                        'auth/invalid-email':       'Endereço de e-mail inválido.',
                        'auth/too-many-requests':   'Muitas tentativas. Aguarda uns minutos.'
                    };
                    ModalView.showToast(msgs[err.code] || 'Erro: ' + (err.code || err.message), 'error');
                } finally {
                    mainBtn.disabled  = false;
                    mainBtn.innerText = original;
                }
            };
        }

        document.getElementById('auth-password')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') mainBtn?.click();
        });
    }

    _bindGoogleLogin() {
        const btn = document.getElementById('auth-google-btn');
        if (!btn) return;
        btn.onclick = async () => {
            btn.disabled  = true;
            btn.innerText = 'A autenticar...';
            try {
                const result = await signInWithPopup(auth, this._googleProvider);
                const user   = result.user;
                const prefs  = await UserModel.getPrefs(user.uid);
                if (!prefs?.userName) {
                    const name = user.displayName || user.email?.split('@')[0] || 'Utilizador';
                    await UserModel.savePrefs(user.uid, {
                        userName: name, appPassword: '', appPinHash: '', lgpdConsent: true,
                        createdAt: new Date().toISOString()
                    });
                    ModalView.showToast(`Bem-vindo, ${name}!`, 'success');
                }
                this._skipNextLoginLog = true;
                LogModel.write('user_login_google', user.uid, {
                    email: user.email || '', name: user.displayName || ''
                });
            } catch (err) {
                if (err.code === 'auth/popup-blocked' || err.code === 'auth/popup-cancelled') {
                    try { await signInWithRedirect(auth, this._googleProvider); } catch (_) {}
                } else if (err.code !== 'auth/popup-closed-by-user') {
                    ModalView.showToast('Erro no login com Google: ' + (err.message || err.code), 'error');
                    btn.disabled  = false;
                    btn.innerText = 'Continuar com Google';
                }
                return;
            }
            btn.disabled  = false;
            btn.innerText = 'Continuar com Google';
        };
    }

    _bindForgotPassword() {
        const link = document.getElementById('auth-forgot-password');
        if (!link) return;
        link.onclick = async () => {
            const email = document.getElementById('auth-email')?.value?.trim();
            if (!email) {
                ModalView.showToast('Escreve o teu e-mail no campo acima primeiro.', 'error');
                return;
            }
            try {
                await sendPasswordResetEmail(auth, email);
                ModalView.showToast('E-mail de recuperação enviado! Verifica a caixa de entrada.', 'success');
            } catch (err) {
                const msgs = {
                    'auth/user-not-found': 'Não existe conta com este e-mail.',
                    'auth/invalid-email':  'E-mail inválido.'
                };
                ModalView.showToast(msgs[err.code] || 'Erro: ' + err.message, 'error');
            }
        };
    }

    _bindLockScreen() {
        const unlockBtn = document.getElementById('unlock-btn');
        if (unlockBtn) {
            unlockBtn.onclick = async () => {
                const inputEl = document.getElementById('lock-password-input');
                const val     = inputEl?.value || '';
                const hashed  = await sha256Hex(val);

                if ((this._profilePinHash && hashed === this._profilePinHash) ||
                    (this._legacyPin && val === this._legacyPin)) {
                    // Migra PIN legado para SHA-256
                    if (this._legacyPin && !this._profilePinHash && state.currentUser) {
                        await UserModel.savePrefs(state.currentUser.uid, { appPinHash: hashed, appPassword: '' }).catch(() => {});
                        this._profilePinHash = hashed;
                        this._legacyPin = '';
                    }
                    if (inputEl) inputEl.value = '';
                    this._showMainApp();
                } else {
                    ModalView.showToast('PIN incorreto!', 'error');
                    if (inputEl) inputEl.value = '';
                }
            };
        }

        document.getElementById('lock-password-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') document.getElementById('unlock-btn')?.click();
        });

        const forgotBtn = document.getElementById('forgot-pin-btn');
        if (forgotBtn) {
            forgotBtn.onclick = async () => {
                const user = state.currentUser;
                if (!user) return;
                const isPasswordUser = user.providerData?.some(p => p.providerId === 'password');

                if (isPasswordUser) {
                    ModalView.openConfirmModal({
                        title: 'Remover PIN de Segurança',
                        htmlMessage: `
                            <p class="text-xs text-slate-500 mb-3">Confirma a palavra-passe da tua conta para remover o PIN:</p>
                            <input type="password" id="reauth-pin-pass" placeholder="Palavra-passe da conta"
                                class="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none">`,
                        confirmLabel: 'Confirmar e Remover PIN',
                        confirmClass: 'w-full py-4 bg-indigo-600 text-white font-bold rounded-2xl transition hover:bg-indigo-700',
                        onConfirm: async () => {
                            const pwd = document.getElementById('reauth-pin-pass')?.value || '';
                            try {
                                const cred = EmailAuthProvider.credential(user.email, pwd);
                                await reauthenticateWithCredential(user, cred);
                                await UserModel.savePrefs(user.uid, { appPinHash: '', appPassword: '' });
                                this._profilePinHash = '';
                                this._legacyPin = '';
                                ModalView.showToast('PIN removido com segurança.', 'success');
                                this._showMainApp();
                            } catch {
                                ModalView.showToast('Palavra-passe incorreta.', 'error');
                            }
                        }
                    });
                } else {
                    try {
                        await reauthenticateWithPopup(user, this._googleProvider);
                        await UserModel.savePrefs(user.uid, { appPinHash: '', appPassword: '' });
                        this._profilePinHash = '';
                        this._legacyPin = '';
                        ModalView.showToast('PIN removido com segurança.', 'success');
                        this._showMainApp();
                    } catch {
                        ModalView.showToast('Reautenticação cancelada ou falhou.', 'error');
                    }
                }
            };
        }
    }

    _bindProfileModal() {
        document.getElementById('nav-avatar')?.addEventListener('click', () => this.openProfileModal());
        document.getElementById('btn-save-profile')?.addEventListener('click', () => this.saveProfile());
        document.getElementById('btn-logout')?.addEventListener('click', () => this.logout());
        document.getElementById('btn-export-json')?.addEventListener('click', () => ExportUtils.exportDatabaseToJson());
        document.getElementById('btn-export-csv')?.addEventListener('click', () => {
            ExportUtils.exportTransactionsToCSV(state.transactions, 'ntfinancas_completo');
            ModalView.showToast('CSV exportado!', 'success');
        });

        const importInput = document.getElementById('import-json-file');
        document.getElementById('btn-import-json')?.addEventListener('click', () => importInput?.click());
        importInput?.addEventListener('change', async () => {
            const file = importInput.files?.[0];
            if (!file) return;
            try {
                const res = await ExportUtils.importDatabaseFromJson(file);
                ModalView.showToast(`Backup restaurado: ${res.transactions} transações, ${res.clients} clientes, ${res.cards} cartões!`, 'success');
            } catch (err) {
                ModalView.showToast(err.message || 'Erro ao restaurar backup.', 'error');
            } finally {
                importInput.value = '';
            }
        });

        this._bindMaskAndValidation('profile-cpf-input', maskCpf, v => !!v.trim() && validateDoc(v).valid);
        this._bindMaskAndValidation('profile-phone-input', maskPhone, v => !v.trim() || validatePhone(v));
        this._bindFieldValidation('profile-birthdate-input', v => !!v && validateBirthdate(v));
        this._bindFieldValidation('profile-email-input', v => !v.trim() || validateEmail(v.trim()));
        this._bindFieldValidation('profile-newpass-input', v => !v || v.length >= 6);
    }

    _bindSidebarBudgetForm() {
        document.getElementById('btn-add-budget')?.addEventListener('click', () => this._addBudgetGoal());
        document.getElementById('budget-amount-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this._addBudgetGoal();
        });
    }

    async _loadProfile(uid) {
        try {
            const prefs = await UserModel.getPrefs(uid);
            this._profilePinHash     = prefs?.appPinHash         || '';
            this._legacyPin          = prefs?.appPassword        || '';
            this._profileName        = prefs?.userName           || '';
            this._profileCpf         = prefs?.cpf                || '';
            this._profilePhone       = prefs?.phone              || '';
            this._profileBirthdate   = prefs?.birthdate          || '';
            state.sharedSpaceId      = prefs?.sharedSpaceId      || null;
            state.budgets            = prefs?.budgets            || {};
            state.customCategories   = prefs?.customCategories   || [];
            state.customMethods      = prefs?.customMethods      || [];
            state.customMethodsOrder = prefs?.customMethodsOrder || [];
            state.userName           = this._profileName;

            this._updateAvatarUI(this._profileName);
            const lockName = document.getElementById('lock-user-name');
            if (lockName) lockName.innerText = this._profileName || 'Olá!';

            this._renderBudgetGoals();
            this._updateSharedSpaceUI();

            if (this._profilePinHash || this._legacyPin) {
                document.getElementById('app-lock-screen')?.classList.remove('hidden');
                document.getElementById('main-interface')?.classList.add('hidden');
                setTimeout(() => document.getElementById('lock-password-input')?.focus(), 100);
            } else {
                this._showMainApp();
            }
        } catch (err) {
            console.error('Erro ao carregar perfil:', err);
            this._showMainApp();
        }
    }

    _showMainApp() {
        document.getElementById('app-lock-screen')?.classList.add('hidden');
        document.getElementById('main-interface')?.classList.remove('hidden');
        document.getElementById('app-content')?.classList.remove('opacity-0', 'pointer-events-none');
    }

    _updateAvatarUI(name) {
        const initial = (name || 'U').charAt(0).toUpperCase();
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
        set('nav-avatar', initial);
        set('nav-user-name', name ? `Olá, ${name.split(' ')[0]}` : 'Utilizador');
        set('lock-avatar-circle', initial);
        set('welcome-greeting', name ? `Bem-vindo de volta, ${name.split(' ')[0]}! 👋` : '');
    }

    openProfileModal() {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('profile-name-input', this._profileName || '');
        set('profile-pass-input', '');
        set('profile-cpf-input', this._profileCpf || '');
        set('profile-phone-input', this._profilePhone || '');
        set('profile-birthdate-input', this._profileBirthdate || '');
        set('profile-email-input', state.currentUser?.email || '');
        set('profile-newpass-input', '');
        set('profile-currentpass-input', '');

        ['profile-cpf-input', 'profile-phone-input', 'profile-birthdate-input',
         'profile-email-input', 'profile-newpass-input', 'profile-currentpass-input']
            .forEach(id => this._toggleFieldError(id, true));

        this._updateSharedSpaceUI();
        this._renderBudgetGoals();
        document.getElementById('profile-modal')?.classList.remove('hidden');
    }

    _renderMethodsList() {
        this.__renderMethodsListInternal();
        const addMethodBtn = document.getElementById('btn-add-method');
        if (addMethodBtn && !addMethodBtn._bound) {
            addMethodBtn._bound = true;
            addMethodBtn.addEventListener('click', () => this._addMethod());
            document.getElementById('new-method-input')?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') this._addMethod();
            });
        }
    }

    _updateSharedSpaceUI() {
        const spaceInfo = document.getElementById('shared-space-info');
        const spaceCode = document.getElementById('shared-space-code');
        const createBtn = document.getElementById('btn-create-space');
        const joinSect  = document.getElementById('join-space-section');
        if (state.sharedSpaceId) {
            spaceInfo?.classList.remove('hidden');
            if (spaceCode) spaceCode.innerText = state.sharedSpaceId;
            createBtn?.classList.add('hidden');
            joinSect?.classList.add('hidden');
        } else {
            spaceInfo?.classList.add('hidden');
            createBtn?.classList.remove('hidden');
            joinSect?.classList.remove('hidden');
        }
    }

    async saveProfile() {
        const user = state.currentUser;
        if (!user) return;

        const name      = document.getElementById('profile-name-input')?.value?.trim() || this._profileName || 'Utilizador';
        const newPin    = document.getElementById('profile-pass-input')?.value?.trim() || '';
        const cpf       = document.getElementById('profile-cpf-input')?.value?.trim() || '';
        const phone     = document.getElementById('profile-phone-input')?.value?.trim() || '';
        const birthdate = document.getElementById('profile-birthdate-input')?.value || '';
        const email     = document.getElementById('profile-email-input')?.value?.trim() || '';
        const newPass   = document.getElementById('profile-newpass-input')?.value?.trim() || '';
        const currPass  = document.getElementById('profile-currentpass-input')?.value?.trim() || '';

        if (!name) return ModalView.showToast('O nome não pode estar vazio.', 'error');
        if (cpf && !validateDoc(cpf).valid) {
            this._toggleFieldError('profile-cpf-input', false);
            return ModalView.showToast('CPF inválido. Verifica os dígitos.', 'error');
        }
        if (phone && !validatePhone(phone)) {
            this._toggleFieldError('profile-phone-input', false);
            return ModalView.showToast('Telefone inválido.', 'error');
        }
        if (birthdate && !validateBirthdate(birthdate)) {
            this._toggleFieldError('profile-birthdate-input', false);
            return ModalView.showToast('Data de nascimento inválida.', 'error');
        }
        if (!email || !validateEmail(email)) {
            this._toggleFieldError('profile-email-input', false);
            return ModalView.showToast('Indica um e-mail válido.', 'error');
        }
        if (newPass && newPass.length < 6) {
            this._toggleFieldError('profile-newpass-input', false);
            return ModalView.showToast('A nova palavra-passe deve ter pelo menos 6 caracteres.', 'error');
        }

        const emailChanged     = email !== (user.email || '');
        const passwordProvider = user.providerData?.some(p => p.providerId === 'password');

        if (emailChanged || newPass) {
            if (!passwordProvider) {
                return ModalView.showToast('Esta conta usa login Google. Não é possível alterar e-mail/senha aqui.', 'error');
            }
            if (!currPass) {
                this._toggleFieldError('profile-currentpass-input', false);
                return ModalView.showToast('Indica a palavra-passe atual para alterar e-mail ou senha.', 'error');
            }
            try {
                const credential = EmailAuthProvider.credential(user.email, currPass);
                await reauthenticateWithCredential(user, credential);
            } catch (_) {
                this._toggleFieldError('profile-currentpass-input', false);
                return ModalView.showToast('Palavra-passe atual incorreta.', 'error');
            }
            try {
                if (emailChanged) await updateEmail(user, email);
                if (newPass)      await updatePassword(user, newPass);
            } catch (err) {
                return ModalView.showToast('Erro ao atualizar credenciais: ' + (err.code || err.message), 'error');
            }
        }

        document.querySelectorAll('[data-budget-edit]').forEach(inp => {
            const cat = inp.dataset.budgetEdit;
            const val = parseFloat(inp.value);
            if (val > 0) state.budgets[cat] = val;
            else delete state.budgets[cat];
        });

        const prefsPayload = {
            userName:           name,
            cpf,
            phone,
            birthdate,
            budgets:            state.budgets,
            customCategories:   state.customCategories,
            customMethods:      state.customMethods,
            customMethodsOrder: state.customMethodsOrder
        };

        if (newPin) {
            const pinHash = await sha256Hex(newPin);
            prefsPayload.appPinHash  = pinHash;
            prefsPayload.appPassword = '';
            this._profilePinHash = pinHash;
            this._legacyPin      = '';
        }

        await UserModel.savePrefs(user.uid, prefsPayload);
        try { await AdminModel.saveUser(user.uid, { name, email, cpf }); } catch (_) {}

        this._profileName      = name;
        this._profileCpf       = cpf;
        this._profilePhone     = phone;
        this._profileBirthdate = birthdate;
        state.userName         = name;
        this._updateAvatarUI(name);

        ModalView.showToast('Perfil guardado com sucesso!', 'success');
        document.getElementById('profile-modal')?.classList.add('hidden');
    }

    _renderBudgetGoals() {
        const container = document.getElementById('budget-goals-list');
        if (!container) return;

        const entries = Object.entries(state.budgets || {});
        if (!entries.length) {
            container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-2">Sem metas. Adiciona abaixo.</p>`;
        } else {
            container.innerHTML = entries.map(([cat, val]) => `
                <div class="flex items-center gap-2 mb-2">
                    <span class="flex-1 text-sm font-medium text-slate-700 truncate">${esc(cat)}</span>
                    <input type="number" data-budget-edit="${esc(cat)}" value="${val}" min="1"
                        class="w-28 p-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-right outline-none focus:ring-2 focus:ring-indigo-300">
                    <span class="text-[10px] text-slate-400 shrink-0">R$/mês</span>
                    <button data-budget-delete="${esc(cat)}" class="text-slate-300 hover:text-rose-500 transition-colors font-bold px-1 shrink-0">✕</button>
                </div>`).join('');

            container.querySelectorAll('[data-budget-delete]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    delete state.budgets[btn.dataset.budgetDelete];
                    this._renderBudgetGoals();
                    if (state.currentUser?.uid) await UserModel.savePrefs(state.currentUser.uid, { budgets: state.budgets }).catch(() => {});
                });
            });

            container.querySelectorAll('[data-budget-edit]').forEach(inp => {
                inp.addEventListener('change', async () => {
                    const cat = inp.dataset.budgetEdit;
                    const val = parseFloat(inp.value);
                    if (val > 0) state.budgets[cat] = val;
                    else delete state.budgets[cat];
                    if (state.currentUser?.uid) await UserModel.savePrefs(state.currentUser.uid, { budgets: state.budgets }).catch(() => {});
                });
            });
        }

        const sel = document.getElementById('budget-cat-select');
        if (!sel) return;
        const all  = [...DEFAULT_EXPENSE_CATEGORIES, ...state.customCategories];
        const used = Object.keys(state.budgets || {});
        const free = all.filter(c => !used.includes(c));
        sel.innerHTML = free.length
            ? free.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')
            : `<option value="" disabled selected>Todas as categorias já têm meta</option>`;
    }

    async _addBudgetGoal() {
        const cat = document.getElementById('budget-cat-select')?.value;
        const val = parseFloat(document.getElementById('budget-amount-input')?.value);
        if (!cat)            { ModalView.showToast('Seleciona uma categoria.', 'error'); return; }
        if (!val || val <= 0){ ModalView.showToast('Define um valor maior que zero.', 'error'); return; }
        state.budgets = { ...state.budgets, [cat]: val };
        const input = document.getElementById('budget-amount-input');
        if (input) input.value = '';
        this._renderBudgetGoals();
        if (state.currentUser?.uid) {
            await UserModel.savePrefs(state.currentUser.uid, { budgets: state.budgets }).catch(() => {});
        }
    }

    __renderMethodsListInternal() {
        const container = document.getElementById('methods-list');
        if (!container) return;

        const allMethods = [...DEFAULT_METHODS, ...state.customMethods];
        const order      = state.customMethodsOrder || [];
        const ordered    = [...allMethods].sort((a, b) => {
            const ia = order.indexOf(a), ib = order.indexOf(b);
            if (ia === -1 && ib === -1) return allMethods.indexOf(a) - allMethods.indexOf(b);
            if (ia === -1) return 1;
            if (ib === -1) return -1;
            return ia - ib;
        });

        container.innerHTML = ordered.map((m, i) => {
            const isDefault = DEFAULT_METHODS.includes(m);
            return `
            <div class="flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-2.5 mb-2 group" data-method-name="${esc(m)}">
                <div class="flex flex-col gap-0.5 shrink-0">
                    <button data-method-up="${i}" title="Subir" class="text-slate-300 hover:text-slate-600 transition leading-none text-xs ${i === 0 ? 'invisible' : ''}">▲</button>
                    <button data-method-down="${i}" title="Descer" class="text-slate-300 hover:text-slate-600 transition leading-none text-xs ${i === ordered.length - 1 ? 'invisible' : ''}">▼</button>
                </div>
                <span class="method-label flex-1 text-sm font-medium text-slate-700 truncate">${esc(m)}</span>
                <input type="text" class="method-edit-input hidden flex-1 p-1.5 text-sm bg-white border border-indigo-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-300" value="${esc(m)}">
                ${isDefault
                    ? `<span class="text-[9px] font-bold text-slate-400 uppercase border border-slate-200 rounded px-1.5 py-0.5 shrink-0">Padrão</span>`
                    : `
                    <button class="method-edit-btn shrink-0 text-slate-300 hover:text-indigo-500 transition text-sm px-1" title="Editar">✎</button>
                    <button class="method-save-btn hidden shrink-0 px-2 py-1 bg-indigo-600 text-white text-xs font-bold rounded-lg hover:bg-indigo-700 transition">OK</button>
                    <button data-method-delete="${esc(m)}" class="shrink-0 text-slate-300 hover:text-rose-500 transition font-bold text-sm px-1" title="Excluir">✕</button>`}
            </div>`;
        }).join('');

        const reorder = (fromIdx, toIdx) => {
            if (toIdx < 0 || toIdx >= ordered.length) return;
            const newOrder = [...ordered];
            [newOrder[fromIdx], newOrder[toIdx]] = [newOrder[toIdx], newOrder[fromIdx]];
            state.customMethodsOrder = newOrder;
            this._saveMethodsOrder();
            this._renderMethodsList();
            if (this.onMethodsChange) this.onMethodsChange();
        };

        container.querySelectorAll('[data-method-up]').forEach(btn => {
            btn.addEventListener('click', () => reorder(parseInt(btn.dataset.methodUp, 10), parseInt(btn.dataset.methodUp, 10) - 1));
        });
        container.querySelectorAll('[data-method-down]').forEach(btn => {
            btn.addEventListener('click', () => reorder(parseInt(btn.dataset.methodDown, 10), parseInt(btn.dataset.methodDown, 10) + 1));
        });

        container.querySelectorAll('[data-method-name]').forEach(row => {
            const oldName = row.dataset.methodName;
            if (DEFAULT_METHODS.includes(oldName)) return;
            const label   = row.querySelector('.method-label');
            const input   = row.querySelector('.method-edit-input');
            const editBtn = row.querySelector('.method-edit-btn');
            const saveBtn = row.querySelector('.method-save-btn');
            if (!editBtn || !saveBtn) return;

            editBtn.addEventListener('click', () => {
                label.classList.add('hidden');
                editBtn.classList.add('hidden');
                input.classList.remove('hidden');
                saveBtn.classList.remove('hidden');
                input.focus(); input.select();
            });

            const doSave = async () => {
                const newName = input.value.trim();
                if (!newName) { ModalView.showToast('O nome não pode estar vazio.', 'error'); return; }
                if (newName.toLowerCase() === oldName.toLowerCase()) {
                    label.classList.remove('hidden'); editBtn.classList.remove('hidden');
                    input.classList.add('hidden');    saveBtn.classList.add('hidden');
                    return;
                }
                const all = [...DEFAULT_METHODS, ...state.customMethods];
                if (all.some(m => m.toLowerCase() === newName.toLowerCase() && m !== oldName)) {
                    ModalView.showToast('Já existe um método com esse nome.', 'error'); return;
                }
                const affected = state.transactions.filter(t => t.method === oldName).length;
                const proceed  = await this._confirmMethodRename(oldName, newName, affected);
                if (!proceed) return;

                state.customMethods = state.customMethods.map(m => m === oldName ? newName : m);
                if (state.customMethodsOrder) {
                    state.customMethodsOrder = state.customMethodsOrder.map(m => m === oldName ? newName : m);
                }
                if (affected > 0 && proceed === 'all') await this._bulkUpdateMethod(oldName, newName);
                if (state.currentUser?.uid) {
                    await UserModel.savePrefs(state.currentUser.uid, {
                        customMethods:      state.customMethods,
                        customMethodsOrder: state.customMethodsOrder
                    });
                }
                this._renderMethodsList();
                if (this.onMethodsChange) this.onMethodsChange();
                ModalView.showToast(`Método renomeado para "${newName}".`, 'success');
            };

            saveBtn.addEventListener('click', doSave);
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSave(); });
        });

        container.querySelectorAll('[data-method-delete]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const name     = btn.dataset.methodDelete;
                const affected = state.transactions.filter(t => t.method === name).length;
                if (affected > 0) {
                    await this._confirmMethodMigration(name, affected);
                } else {
                    ModalView.openConfirmModal({
                        title:        'Excluir Método',
                        htmlMessage:  `Excluir o método <strong>"${esc(name)}"</strong>? Nenhuma transação está vinculada.`,
                        confirmLabel: 'Sim, excluir',
                        onConfirm: async () => {
                            state.customMethods      = state.customMethods.filter(m => m !== name);
                            state.customMethodsOrder = (state.customMethodsOrder || []).filter(m => m !== name);
                            if (state.currentUser?.uid) {
                                await UserModel.savePrefs(state.currentUser.uid, {
                                    customMethods:      state.customMethods,
                                    customMethodsOrder: state.customMethodsOrder
                                });
                            }
                            this._renderMethodsList();
                            if (this.onMethodsChange) this.onMethodsChange();
                            ModalView.showToast(`Método "${name}" removido.`, 'success');
                        }
                    });
                }
            });
        });
    }

    async _confirmMethodRename(oldName, newName, affected) {
        return new Promise(resolve => {
            ModalView.openConfirmModal({
                title: 'Renomear Método',
                htmlMessage: `<strong>"${esc(oldName)}"</strong> → <strong>"${esc(newName)}"</strong><br>
                    <span class="text-xs text-slate-500">${affected} transação(ões) vinculada(s).</span><br><br>
                    <label class="flex items-center gap-2 cursor-pointer text-left">
                        <input type="checkbox" id="method-rename-all" checked class="w-4 h-4 accent-indigo-600">
                        <span class="text-sm text-slate-700">Actualizar também os registos históricos</span>
                    </label>`,
                confirmLabel: 'Confirmar',
                confirmClass: 'w-full py-4 bg-indigo-600 text-white font-bold rounded-2xl transition hover:bg-indigo-700',
                onConfirm: () => resolve(document.getElementById('method-rename-all')?.checked ? 'all' : 'new'),
                onCancel:  () => resolve(false)
            });
        });
    }

    async _confirmMethodMigration(deleteName, affected) {
        const otherMethods = [...DEFAULT_METHODS, ...state.customMethods].filter(m => m !== deleteName);
        const opts = otherMethods.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('');

        return new Promise(resolve => {
            ModalView.openConfirmModal({
                title: 'Migrar Registos',
                htmlMessage: `O método <strong>"${esc(deleteName)}"</strong> tem <strong>${affected} registo(s)</strong> vinculados.<br>
                    Migra-os para outro método antes de excluir:
                    <select id="method-migrate-select" class="w-full mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-300">
                        ${opts}
                    </select>`,
                confirmLabel: 'Migrar e Excluir',
                onConfirm: async () => {
                    const targetMethod = document.getElementById('method-migrate-select')?.value;
                    if (!targetMethod) { ModalView.showToast('Selecciona o método de destino.', 'error'); return; }
                    await this._bulkUpdateMethod(deleteName, targetMethod);
                    state.customMethods      = state.customMethods.filter(m => m !== deleteName);
                    state.customMethodsOrder = (state.customMethodsOrder || []).filter(m => m !== deleteName);
                    if (state.currentUser?.uid) {
                        await UserModel.savePrefs(state.currentUser.uid, {
                            customMethods:      state.customMethods,
                            customMethodsOrder: state.customMethodsOrder
                        });
                    }
                    this._renderMethodsList();
                    if (this.onMethodsChange) this.onMethodsChange();
                    ModalView.showToast(`Registos migrados e "${deleteName}" removido.`, 'success');
                    resolve(true);
                },
                onCancel: () => resolve(false)
            });
        });
    }

    async _bulkUpdateMethod(oldMethod, newMethod) {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        const spaceId = (state.viewMode === 'shared' && state.sharedSpaceId) ? state.sharedSpaceId : null;
        const ids     = state.transactions.filter(t => t.method === oldMethod).map(t => t.id);
        await TransactionModel.bulkUpdateFields(uid, ids, { method: newMethod }, spaceId);
    }

    async _saveMethodsOrder() {
        const uid = state.currentUser?.uid;
        if (!uid) return;
        await UserModel.savePrefs(uid, { customMethodsOrder: state.customMethodsOrder }).catch(() => {});
    }

    async _addMethod() {
        const input = document.getElementById('new-method-input');
        const name  = input?.value?.trim();
        if (!name) { ModalView.showToast('Escreve o nome do método.', 'error'); return; }
        const all = [...DEFAULT_METHODS, ...state.customMethods];
        if (all.some(m => m.toLowerCase() === name.toLowerCase())) {
            ModalView.showToast('Este método já existe.', 'error');
            return;
        }
        state.customMethods = [...state.customMethods, name];
        if (input) input.value = '';
        if (state.currentUser?.uid) {
            await UserModel.savePrefs(state.currentUser.uid, { customMethods: state.customMethods }).catch(() => {});
        }
        this._renderMethodsList();
        if (this.onMethodsChange) this.onMethodsChange();
        ModalView.showToast(`Método "${name}" adicionado!`, 'success');
    }

    async logout() {
        const user = state.currentUser;
        if (user) {
            await LogModel.write('user_logout', user.uid, {
                email: user.email || '',
                name:  state.userName || user.displayName || ''
            });
        }
        await signOut(auth);
        window.location.reload();
    }
}
