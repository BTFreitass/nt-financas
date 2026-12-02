/**
 * state.js — Estado global reactivo partilhado entre todos os controllers e views.
 * É o único ponto de verdade para os dados em memória da aplicação.
 */
export const state = {
    /** Utilizador Firebase autenticado (ou null) */
    currentUser: null,
    /** Se o utilizador tem custom claim admin ou email na lista fallback */
    isAdmin: false,
    /** Lista de transações sincronizadas */
    transactions: [],
    /** Lista de clientes/fornecedores */
    clients: [],
    /** Lista de contas/carteiras bancárias */
    accounts: [],
    /** Regras de categorização automática */
    rules: [],
    /** Instância do gráfico de barras (Chart.js) */
    chart: null,
    /** Instância do gráfico de pizza (Chart.js) */
    pieChart: null,
    /** ID do cliente a ser editado (null se não estiver em edição) */
    editingClientId: null,
    /** Unsubscribes de listeners Firestore */
    unsubscribeTrans: null,
    unsubscribeSettings: null,
    unsubscribeClients: null,
    unsubscribeAccounts: null,
    unsubscribeRules: null,
    /** Modo de visualização: 'personal' | 'shared' */
    viewMode: 'personal',
    /** ID do espaço partilhado activo (null se modo pessoal) */
    sharedSpaceId: null,
    /** Mapa de nomes dos membros do espaço partilhado: { uid: nome } */
    sharedMemberNames: {},
    /** Nome de exibição do utilizador */
    userName: '',
    /** Metas de gastos por categoria: { categoria: valorMeta } */
    budgets: {},
    /** Categorias criadas pelo utilizador (além das padrão) */
    customCategories: [],
    /** Formas de pagamento criadas pelo utilizador (além das padrão) */
    customMethods: [],
    /** Ordem preferida para todos os métodos (padrão + personalizados) */
    customMethodsOrder: [],
    /** Cartões bancários: [{ bankName, closingDay, dueDay, limit }] */
    cards: [],
    /** Modo escuro activo */
    darkMode: false,
    /** Modo privacidade (oculta valores monetários) */
    privacyMode: false,
    /** Lista de cofrinhos em memória */
    savings: [],
    /** Lista de empréstimos em memória */
    loans: [],
    /** Lista de assinaturas recorrentes */
    subscriptions: [],
};
