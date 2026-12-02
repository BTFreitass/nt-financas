/**
 * NavigationController — gere o filtro de mês, as tabs (Painel / Planejamento / Clientes / Análise / Admin),
 * modo escuro, modo privacidade, toggle Pessoal/Partilhado e botões de fecho de modais.
 */
import { currentMonthKey } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import { state } from '../state.js';

export class NavigationController {
    constructor({ onMonthChange, onModeChange, onPlanningTab, onAnalyticsTab, onAdminTab }) {
        this.onMonthChange  = onMonthChange;
        this.onModeChange   = onModeChange;
        this.onPlanningTab  = onPlanningTab;
        this.onAnalyticsTab = onAnalyticsTab;
        this.onAdminTab     = onAdminTab;
    }

    init() {
        this._initMonthFilter();
        this._bindTabButtons();
        this._bindModalCloseButtons();
        this._bindDarkModeToggle();
        this._bindPrivacyToggle();
        this._bindModeToggle();
        this._restoreDarkMode();
        this._restorePrivacyMode();
    }

    getSelectedMonth() {
        return document.getElementById('month-filter')?.value || currentMonthKey;
    }

    _initMonthFilter() {
        const monthFilter = document.getElementById('month-filter');
        if (!monthFilter) return;

        const now = new Date();
        for (let i = -6; i <= 24; i++) {
            const d   = new Date(now.getFullYear(), now.getMonth() + i, 1);
            const key = DateUtils.formatLocalMonth(d);
            const opt = document.createElement('option');
            opt.value     = key;
            opt.selected  = (key === currentMonthKey);
            opt.innerText = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
            monthFilter.appendChild(opt);
        }

        monthFilter.onchange = () => {
            if (this.onMonthChange) this.onMonthChange();
        };
    }

    _bindTabButtons() {
        const map = [
            ['tab-dashboard', 'dashboard'],
            ['tab-planning',  'planning'],
            ['tab-clients',   'clients'],
            ['tab-analytics', 'analytics'],
            ['tab-admin',     'admin'],
        ];
        map.forEach(([id, tab]) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.removeAttribute('onclick');
            el.onclick = () => this.switchTab(tab);
        });
    }

    switchTab(tab) {
        const sections = {
            dashboard: document.getElementById('app-content'),
            planning:  document.getElementById('planning-section'),
            clients:   document.getElementById('clients-section'),
            analytics: document.getElementById('analytics-section'),
            admin:     document.getElementById('admin-section'),
        };
        const tabs = {
            dashboard: document.getElementById('tab-dashboard'),
            planning:  document.getElementById('tab-planning'),
            clients:   document.getElementById('tab-clients'),
            analytics: document.getElementById('tab-analytics'),
            admin:     document.getElementById('tab-admin'),
        };

        const active   = ['bg-indigo-600', 'text-white', 'shadow-sm'];
        const inactive = ['text-slate-500', 'hover:bg-slate-100'];

        Object.values(sections).forEach(s => s?.classList.add('hidden'));
        Object.values(tabs).forEach(t => {
            t?.classList.remove(...active);
            t?.classList.add(...inactive);
        });

        sections[tab]?.classList.remove('hidden');
        tabs[tab]?.classList.add(...active);
        tabs[tab]?.classList.remove(...inactive);

        if (tab === 'planning'  && this.onPlanningTab)  this.onPlanningTab();
        if (tab === 'analytics' && this.onAnalyticsTab) this.onAnalyticsTab();
        if (tab === 'admin'     && this.onAdminTab)     this.onAdminTab();
    }

    _bindDarkModeToggle() {
        const btn = document.getElementById('dark-mode-toggle');
        if (btn) btn.onclick = () => this.toggleDarkMode();
    }

    toggleDarkMode() {
        state.darkMode = !state.darkMode;
        document.documentElement.classList.toggle('dark', state.darkMode);
        localStorage.setItem('nt-dark-mode', state.darkMode ? '1' : '0');
        const btn  = document.getElementById('dark-mode-toggle');
        if (btn)  btn.title = state.darkMode ? 'Modo Claro' : 'Modo Escuro';
        const icon = document.getElementById('dark-mode-icon');
        if (icon) icon.innerText = state.darkMode ? '☀️' : '🌙';
    }

    _restoreDarkMode() {
        if (localStorage.getItem('nt-dark-mode') === '1') {
            state.darkMode = true;
            document.documentElement.classList.add('dark');
            const icon = document.getElementById('dark-mode-icon');
            if (icon) icon.innerText = '☀️';
        }
    }

    _bindPrivacyToggle() {
        const btn = document.getElementById('privacy-mode-toggle');
        if (btn) btn.onclick = () => this.togglePrivacyMode();
    }

    togglePrivacyMode() {
        state.privacyMode = !state.privacyMode;
        document.documentElement.classList.toggle('privacy-mode', state.privacyMode);
        localStorage.setItem('nt-privacy-mode', state.privacyMode ? '1' : '0');
        const icon = document.getElementById('privacy-mode-icon');
        if (icon) icon.innerText = state.privacyMode ? '🙈' : '👁️';
    }

    _restorePrivacyMode() {
        if (localStorage.getItem('nt-privacy-mode') === '1') {
            state.privacyMode = true;
            document.documentElement.classList.add('privacy-mode');
            const icon = document.getElementById('privacy-mode-icon');
            if (icon) icon.innerText = '🙈';
        }
    }

    _bindModeToggle() {
        const btnPersonal = document.getElementById('btn-mode-personal');
        const btnShared   = document.getElementById('btn-mode-shared');

        if (btnPersonal) btnPersonal.onclick = () => this._setMode('personal');
        if (btnShared) {
            btnShared.onclick = () => {
                if (!state.sharedSpaceId) {
                    this.switchTab('dashboard');
                    setTimeout(() => {
                        document.getElementById('btn-create-space')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 150);
                    return;
                }
                this._setMode('shared');
            };
        }
    }

    _setMode(mode) {
        state.viewMode = mode;
        this.syncModeButtons(mode);
        try {
            if (this.onModeChange) this.onModeChange(mode);
        } catch (e) {
            console.error('[Nav] onModeChange error:', e);
        }
    }

    syncModeButtons(mode) {
        const btnPersonal = document.getElementById('btn-mode-personal');
        const btnShared   = document.getElementById('btn-mode-shared');
        const active   = ['bg-indigo-600', 'text-white'];
        const inactive = ['text-slate-500', 'hover:bg-slate-100'];

        if (mode === 'personal') {
            btnPersonal?.classList.add(...active);
            btnPersonal?.classList.remove(...inactive);
            btnShared?.classList.remove(...active);
            btnShared?.classList.add(...inactive);
        } else {
            btnShared?.classList.add(...active);
            btnShared?.classList.remove(...inactive);
            btnPersonal?.classList.remove(...active);
            btnPersonal?.classList.add(...inactive);
        }
    }

    _bindModalCloseButtons() {
        document.getElementById('btn-open-import-modal')?.addEventListener('click', () => {
            document.getElementById('import-modal')?.classList.remove('hidden');
        });
        document.querySelectorAll('[data-close-import]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.getElementById('import-modal')?.classList.add('hidden');
                const textEl = document.getElementById('import-text');
                if (textEl) textEl.value = '';
            });
        });
        document.getElementById('btn-close-summary-modal')?.addEventListener('click', () => {
            document.getElementById('summary-modal')?.classList.add('hidden');
        });
        document.getElementById('btn-close-profile-modal')?.addEventListener('click', () => {
            document.getElementById('profile-modal')?.classList.add('hidden');
        });
    }
}
