/**
 * app.js — Ponto de entrada da aplicação NT Finanças 3.0 (Vite + Tailwind + Firebase).
 */
import '../css/styles.css';
import { state } from './state.js';
import { DashboardView }          from './views/DashboardView.js';
import { CalendarView }           from './views/CalendarView.js';
import { ModalView }              from './views/ModalView.js';
import { AuthController }         from './controllers/AuthController.js';
import { TransactionController }  from './controllers/TransactionController.js';
import { ClientsController }      from './controllers/ClientsController.js';
import { NavigationController }   from './controllers/NavigationController.js';
import { SharingController }      from './controllers/SharingController.js';
import { OpenFinanceController }  from './controllers/OpenFinanceController.js';
import { CardController }         from './controllers/CardController.js';
import { SavingsController }      from './controllers/SavingsController.js';
import { LoanController }         from './controllers/LoanController.js';
import { SubscriptionController } from './controllers/SubscriptionController.js';
import { AnalyticsController }    from './controllers/AnalyticsController.js';
import { AdminController }        from './controllers/AdminController.js';
import { AccountController }      from './controllers/AccountController.js';
import { RuleController }         from './controllers/RuleController.js';
import { AICommandService }       from './services/AICommandService.js';
import { ReceiptService }         from './services/ReceiptService.js';

const subscriptionController = new SubscriptionController();

const renderCalendar = () => {
    CalendarView.render(navController.getSelectedMonth(), {
        cards:         state.cards,
        subscriptions: state.subscriptions,
        loans:         state.loans,
        transactions:  state.transactions
    });
};

const navController = new NavigationController({
    onMonthChange: () => {
        transactionController.refreshDashboard();
        cardController.renderCards();
        loanController._renderLoans();
        renderCalendar();
        const uid = state.currentUser?.uid;
        if (uid) subscriptionController.propagateForMonth(uid, navController.getSelectedMonth());
    },
    onModeChange: (mode) => {
        const uid = state.currentUser?.uid;
        try {
            transactionController.restartSync({
                onFirstLoad: () => {
                    if (uid) {
                        subscriptionController._propagatedMonths.clear();
                        subscriptionController.propagateForMonth(uid, navController.getSelectedMonth());
                    }
                }
            });
        } catch (e) { console.error(e); }
        try { savingsController.restartSync();      } catch (e) { console.error(e); }
        try { loanController.restartSync();         } catch (e) { console.error(e); }
        try { subscriptionController.restartSync(); } catch (e) { console.error(e); }
        DashboardView.updateViewModeUI(mode);
    },
    onPlanningTab:  () => { cardController.renderCards(); renderCalendar(); },
    onAnalyticsTab: () => analyticsController.render(),
    onAdminTab:     () => adminController.render()
});

const accountController = new AccountController({
    onAccountsChange: () => transactionController.refreshDashboard()
});

const ruleController = new RuleController();

const transactionController = new TransactionController({
    getSelectedMonth: () => navController.getSelectedMonth(),
    onTransactionsUpdated: () => {
        accountController.render();
        cardController.renderCards();
        renderCalendar();
    }
});

const clientsController = new ClientsController();

const sharingController = new SharingController({
    onModeChange: (mode) => {
        navController.syncModeButtons(mode);
        const uid = state.currentUser?.uid;
        try {
            transactionController.restartSync({
                onFirstLoad: () => {
                    if (uid) {
                        subscriptionController._propagatedMonths.clear();
                        subscriptionController.propagateForMonth(uid, navController.getSelectedMonth());
                    }
                }
            });
        } catch (e) { console.error(e); }
        try { savingsController.restartSync();      } catch (e) { console.error(e); }
        try { loanController.restartSync();         } catch (e) { console.error(e); }
        try { subscriptionController.restartSync(); } catch (e) { console.error(e); }
        DashboardView.updateViewModeUI(mode);
    }
});

const openFinanceController = new OpenFinanceController({
    onImport: (t) => transactionController.addTransaction(t)
});

const cardController = new CardController({
    getSelectedMonth: () => navController.getSelectedMonth()
});

const savingsController = new SavingsController();

const loanController = new LoanController({
    getSelectedMonth: () => navController.getSelectedMonth()
});

const analyticsController = new AnalyticsController();
const adminController     = new AdminController();

const authController = new AuthController({
    onMethodsChange: () => transactionController.refreshMethodSelectors(),
    onLogin: async (user) => {
        transactionController.startSync({
            onFirstLoad: () => {
                subscriptionController.propagateForMonth(user.uid, navController.getSelectedMonth());
            }
        });
        clientsController.startSync();
        accountController.startSync(user.uid);
        ruleController.startSync(user.uid);
        savingsController.startSync(user.uid);
        loanController.startSync(user.uid);
        subscriptionController.startSync(user.uid);
        await cardController.loadCards(user.uid);
        transactionController.refreshCategorySelectors();
        transactionController.refreshMethodSelectors();
        subscriptionController.refreshCategorySelect();
        ruleController.refreshCategorySelect();
        await adminController.onLogin(user);
    },
    onLogout: () => {
        transactionController.stopSync();
        clientsController.stopSync();
        accountController.stopSync();
        ruleController.stopSync();
        savingsController.stopSync();
        loanController.stopSync();
        subscriptionController.stopSync();
        adminController.onLogout();
    }
});

/** Entrada por voz (Web Speech API) e leitura de foto de cupom fiscal (Gemini multimodal) */
function bindAIEnhancements() {
    const inputEl   = document.getElementById('ai-input');
    const submitBtn = document.getElementById('ai-submit');
    const voiceBtn  = document.getElementById('ai-voice-btn');
    const photoBtn  = document.getElementById('ai-photo-btn');
    const photoInp  = document.getElementById('ai-photo-input');

    const runAI = async () => {
        const text = inputEl?.value?.trim();
        if (!text) return;
        await AICommandService.handle(text, navController.getSelectedMonth());
    };

    if (submitBtn) submitBtn.onclick = runAI;
    inputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runAI(); }
    });

    document.getElementById('ai-answer-close')?.addEventListener('click', () => {
        document.getElementById('ai-answer-box')?.classList.add('hidden');
    });

    // Web Speech API (voz)
    if (voiceBtn) {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRec) {
            voiceBtn.classList.add('hidden');
        } else {
            voiceBtn.addEventListener('click', () => {
                const rec = new SpeechRec();
                rec.lang = 'pt-BR';
                rec.interimResults = false;
                voiceBtn.classList.add('text-rose-500', 'animate-pulse');
                rec.onresult = (e) => {
                    const transcript = e.results?.[0]?.[0]?.transcript || '';
                    if (inputEl && transcript) {
                        inputEl.value = transcript;
                        runAI();
                    }
                };
                rec.onerror = () => ModalView.showToast('Não foi possível capturar o áudio.', 'error');
                rec.onend   = () => voiceBtn.classList.remove('text-rose-500', 'animate-pulse');
                rec.start();
            });
        }
    }

    // Cupom fiscal por foto (multimodal Gemini)
    photoBtn?.addEventListener('click', () => photoInp?.click());
    photoInp?.addEventListener('change', async () => {
        const file = photoInp.files?.[0];
        if (!file) return;
        try {
            const base64 = await ReceiptService.fileToBase64(file);
            await AICommandService.handle(
                'Extrai a transação deste cupom/recibo fiscal.',
                navController.getSelectedMonth(),
                { imageBase64: base64, imageMimeType: file.type || 'image/jpeg' }
            );
        } catch (err) {
            ModalView.showToast(err.message || 'Erro ao ler imagem.', 'error');
        } finally {
            photoInp.value = '';
        }
    });
}

window.addEventListener('DOMContentLoaded', () => {
    try {
        const canvas = document.getElementById('projectionChart');
        if (canvas) state.chart = DashboardView.initChart(canvas);
        const pieCanvas = document.getElementById('pieChart');
        if (pieCanvas) state.pieChart = DashboardView.initPieChart(pieCanvas);
    } catch (e) {
        console.warn('Chart.js: falha na inicialização dos gráficos:', e);
    }

    navController.init();
    transactionController.init();
    accountController.init();
    ruleController.init();
    clientsController.init();
    sharingController.init();
    openFinanceController.init();
    cardController.init();
    savingsController.init();
    loanController.init();
    subscriptionController.init();
    analyticsController.init();
    adminController.init();
    bindAIEnhancements();

    // Modal unificado Categorias & Métodos
    const openCatMethodsModal = (tab = 'categories') => {
        transactionController.refreshCategorySelectors();
        authController._renderMethodsList();
        const panelCat     = document.getElementById('cat-methods-panel-cat');
        const panelMethods = document.getElementById('cat-methods-panel-methods');
        const tabCat       = document.getElementById('cat-methods-tab-cat');
        const tabMethods   = document.getElementById('cat-methods-tab-methods');
        const isMethods    = tab === 'methods';
        panelCat?.classList.toggle('hidden', isMethods);
        panelMethods?.classList.toggle('hidden', !isMethods);
        tabMethods?.classList.toggle('bg-white', isMethods);
        tabMethods?.classList.toggle('text-slate-900', isMethods);
        tabMethods?.classList.toggle('shadow-sm', isMethods);
        tabCat?.classList.toggle('bg-white', !isMethods);
        tabCat?.classList.toggle('text-slate-900', !isMethods);
        tabCat?.classList.toggle('shadow-sm', !isMethods);
        document.getElementById('cat-methods-modal')?.classList.remove('hidden');
    };

    document.getElementById('btn-close-cat-methods-modal')?.addEventListener('click', () => {
        document.getElementById('cat-methods-modal')?.classList.add('hidden');
    });
    document.getElementById('cat-methods-tab-cat')?.addEventListener('click', () => openCatMethodsModal('categories'));
    document.getElementById('cat-methods-tab-methods')?.addEventListener('click', () => openCatMethodsModal('methods'));
    document.getElementById('btn-new-category-inline')?.addEventListener('click', () => openCatMethodsModal('categories'));
    document.getElementById('btn-open-cat-methods-from-profile')?.addEventListener('click', () => {
        document.getElementById('profile-modal')?.classList.add('hidden');
        openCatMethodsModal('methods');
    });

    document.getElementById('btn-open-pdf-panel')?.addEventListener('click', () => {
        document.getElementById('pdf-modal')?.classList.remove('hidden');
    });
    document.getElementById('btn-close-pdf-modal')?.addEventListener('click', () => {
        document.getElementById('pdf-modal')?.classList.add('hidden');
    });

    authController.init();
});
