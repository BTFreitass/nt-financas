/**
 * NavigationController — gere o filtro de mês, tabs com indicador underline executivo,
 * modo escuro, modo privacidade, toggle Pessoal/Partilhado e botões de fecho de modais.
 */
import { currentMonthKey } from '../config.js';
import { DateUtils } from '../utils/DateUtils.js';
import { state } from '../state.js';

const SVG_SUN  = '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.75" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path stroke-linecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>';
const SVG_MOON = '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.75" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>';
const SVG_EYE     = '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.75" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const SVG_EYE_OFF = '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.75" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17.94 17.94A10.07 10.07 0 0112 20c-6.5 0-10-8-10-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c6.5 0 10 8 10 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24M1 1l22 22"/></svg>';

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

        const active   = ['text-slate-900', 'border-slate-900', 'font-semibold'];
        const inactive = ['text-slate-500', 'border-transparent', 'hover:text-slate-800', 'font-medium'];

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
        if (icon) icon.innerHTML = state.darkMode ? SVG_SUN : SVG_MOON;
    }

    _restoreDarkMode() {
        const icon = document.getElementById('dark-mode-icon');
        if (localStorage.getItem('nt-dark-mode') === '1') {
            state.darkMode = true;
            document.documentElement.classList.add('dark');
            if (icon) icon.innerHTML = SVG_SUN;
        } else if (icon) {
            icon.innerHTML = SVG_MOON;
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
        if (icon) icon.innerHTML = state.privacyMode ? SVG_EYE_OFF : SVG_EYE;
    }

    _restorePrivacyMode() {
        const icon = document.getElementById('privacy-mode-icon');
        if (localStorage.getItem('nt-privacy-mode') === '1') {
            state.privacyMode = true;
            document.documentElement.classList.add('privacy-mode');
            if (icon) icon.innerHTML = SVG_EYE_OFF;
        } else if (icon) {
            icon.innerHTML = SVG_EYE;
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
        const active   = ['bg-white', 'text-slate-900', 'shadow-xs'];
        const inactive = ['text-slate-500', 'hover:text-slate-800'];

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
