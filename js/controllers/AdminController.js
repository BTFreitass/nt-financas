/**
 * AdminController — painel de administração da aplicação NT Finanças.
 * Valida acesso via Custom Claim `admin` do Firebase (com fallback para ADMIN_EMAILS em dev).
 * Todas as renderizações usam esc() contra XSS.
 */
import { AdminModel } from '../models/AdminModel.js';
import { LogModel } from '../models/LogModel.js';
import { ADMIN_EMAILS, USE_CLOUD_FUNCTIONS } from '../config.js';
import { functions } from '../firebase.js';
import { httpsCallable } from 'firebase/functions';
import { state } from '../state.js';
import { ModalView } from '../views/ModalView.js';
import { DateUtils } from '../utils/DateUtils.js';
import { esc } from '../utils/sanitize.js';

const fmtDate = (iso) => iso
    ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

const LOG_LABELS = {
    user_registered:   { label: 'Registo',      color: 'bg-emerald-100 text-emerald-700' },
    user_login_email:  { label: 'Login e-mail', color: 'bg-indigo-100 text-indigo-700'   },
    user_login_google: { label: 'Login Google', color: 'bg-blue-100 text-blue-700'       },
    user_logout:       { label: 'Logout',       color: 'bg-slate-100 text-slate-500'     },
    error:             { label: 'Erro',         color: 'bg-rose-100 text-rose-700'       },
};

export class AdminController {
    init() {
        document.getElementById('btn-refresh-admin')?.addEventListener('click', () => this.render());
        document.getElementById('admin-section')?.addEventListener('refresh-admin', () => this.render());
    }

    async onLogin(user) {
        const isAdmin = await this._checkAdmin(user);
        state.isAdmin = isAdmin;
        const tab = document.getElementById('tab-admin');
        if (tab) tab.classList.toggle('hidden', !isAdmin);
    }

    onLogout() {
        state.isAdmin = false;
        document.getElementById('tab-admin')?.classList.add('hidden');
        document.getElementById('admin-section')?.classList.add('hidden');
    }

    async _checkAdmin(user) {
        if (!user) return false;
        try {
            const tokenRes = await user.getIdTokenResult();
            if (tokenRes?.claims?.admin === true) return true;
            if (USE_CLOUD_FUNCTIONS) {
                const sync = httpsCallable(functions, 'syncAdminClaim');
                const res  = await sync();
                if (res?.data?.isAdmin) {
                    await user.getIdToken(true);
                    return true;
                }
            }
        } catch (_) {}
        return Boolean(user.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));
    }

    async render() {
        if (!state.isAdmin) return;
        this._showLoading();
        try {
            const [users, logs] = await Promise.all([
                AdminModel.getAllUsers(),
                LogModel.getLast(100)
            ]);
            this._renderMetrics(users, logs);
            this._renderLogs(logs);
            this._renderUsers(users);
        } catch (err) {
            console.error('AdminController.render:', err);
            ModalView.showToast('Erro ao carregar dados de admin.', 'error');
        }
    }

    _showLoading() {
        const loading = `<p class="text-xs text-slate-400 italic text-center py-6">A carregar…</p>`;
        ['admin-stats', 'admin-logs-list', 'admin-users-list'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = loading;
        });
    }

    _renderMetrics(users, logs) {
        const el = document.getElementById('admin-stats');
        if (!el) return;

        const today  = DateUtils.today();
        const last7  = new Date(Date.now() - 7 * 864e5).toISOString();
        const last30 = new Date(Date.now() - 30 * 864e5).toISOString();

        const registeredToday = users.filter(u => (u.createdAt || '').startsWith(today)).length;
        const activeLastWeek  = users.filter(u => (u.lastLogin || '') >= last7).length;
        const activeLastMonth = users.filter(u => (u.lastLogin || '') >= last30).length;
        const loginsToday     = logs.filter(l => l.type !== 'user_logout' && l.type !== 'error' && (l.timestamp || '').startsWith(today)).length;
        const errorsTotal     = logs.filter(l => l.type === 'error').length;

        el.innerHTML = `
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-8">
                ${this._statCard('Utilizadores',    users.length,    'text-indigo-700',  'bg-indigo-50 border-indigo-100')}
                ${this._statCard('Registos Hoje',   registeredToday, 'text-emerald-700', 'bg-emerald-50 border-emerald-100')}
                ${this._statCard('Activos 7 dias',  activeLastWeek,  'text-violet-700',  'bg-violet-50 border-violet-100')}
                ${this._statCard('Activos 30 dias', activeLastMonth, 'text-amber-700',   'bg-amber-50 border-amber-100')}
                ${this._statCard('Logins Hoje',     loginsToday,     'text-blue-700',    'bg-blue-50 border-blue-100')}
            </div>
            ${errorsTotal > 0 ? `
                <div class="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3">
                    <span class="text-rose-500 font-bold text-lg">⚠️</span>
                    <span class="text-sm text-rose-700 font-semibold">${errorsTotal} erro(s) registado(s) nos logs do sistema.</span>
                </div>` : ''}
        `;
    }

    _renderLogs(logs) {
        const el = document.getElementById('admin-logs-list');
        if (!el) return;
        if (!logs.length) {
            el.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-4">Sem logs registados.</p>`;
            return;
        }
        el.innerHTML = `
            <div class="overflow-x-auto">
                <table class="w-full text-sm">
                    <thead>
                        <tr class="text-[10px] text-slate-400 uppercase font-bold border-b border-slate-100">
                            <th class="py-2 px-3 text-left">Tipo</th>
                            <th class="py-2 px-3 text-left">Utilizador</th>
                            <th class="py-2 px-3 text-left hidden sm:table-cell">E-mail</th>
                            <th class="py-2 px-3 text-left">Data/Hora</th>
                            <th class="py-2 px-3 text-left hidden lg:table-cell">Mensagem</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-50">
                        ${logs.map(log => {
                            const meta = LOG_LABELS[log.type] || { label: log.type, color: 'bg-slate-100 text-slate-500' };
                            return `
                                <tr class="hover:bg-slate-50/50 transition-colors">
                                    <td class="py-2 px-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.color}">${esc(meta.label)}</span></td>
                                    <td class="py-2 px-3 font-medium text-slate-700 text-xs">${esc(log.name) || '—'}</td>
                                    <td class="py-2 px-3 text-slate-400 text-xs hidden sm:table-cell">${esc(log.email) || '—'}</td>
                                    <td class="py-2 px-3 text-slate-400 text-xs">${esc(fmtDate(log.timestamp))}</td>
                                    <td class="py-2 px-3 text-slate-300 text-[10px] hidden lg:table-cell">${esc(log.message)}</td>
                                </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>`;
    }

    _renderUsers(users) {
        const el = document.getElementById('admin-users-list');
        if (!el) return;
        if (!users.length) {
            el.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-4">Nenhum utilizador registado.</p>`;
            return;
        }
        el.innerHTML = `
            <div class="overflow-x-auto">
                <table class="w-full text-sm">
                    <thead>
                        <tr class="text-[10px] text-slate-400 uppercase font-bold border-b border-slate-100">
                            <th class="py-3 px-4 text-left">Nome</th>
                            <th class="py-3 px-4 text-left">E-mail</th>
                            <th class="py-3 px-4 text-left hidden sm:table-cell">CPF/Doc</th>
                            <th class="py-3 px-4 text-left hidden md:table-cell">Registado em</th>
                            <th class="py-3 px-4 text-left">Último acesso</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-50">
                        ${users
                            .sort((a, b) => (b.lastLogin || '').localeCompare(a.lastLogin || ''))
                            .map(u => `
                                <tr class="hover:bg-slate-50/50 transition-colors">
                                    <td class="py-3 px-4 font-semibold text-slate-800">${esc(u.name) || '—'}</td>
                                    <td class="py-3 px-4 text-slate-600 text-xs">${esc(u.email) || '—'}</td>
                                    <td class="py-3 px-4 text-slate-400 text-xs hidden sm:table-cell">${u.cpf ? esc(u.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')) : '—'}</td>
                                    <td class="py-3 px-4 text-slate-400 text-xs hidden md:table-cell">${esc(fmtDate(u.createdAt))}</td>
                                    <td class="py-3 px-4 text-slate-400 text-xs">${esc(fmtDate(u.lastLogin))}</td>
                                </tr>`).join('')}
                    </tbody>
                </table>
            </div>`;
    }

    _statCard(label, value, valueClass, cardClass) {
        return `
            <div class="p-5 rounded-3xl border ${cardClass} dark-card">
                <div class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">${esc(label)}</div>
                <div class="text-2xl font-bold ${valueClass}">${esc(value)}</div>
            </div>`;
    }
}
