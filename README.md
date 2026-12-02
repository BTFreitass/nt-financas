# NT Finanças 3.0

Aplicação web de gestão financeira pessoal e compartilhada construída com **Vite + Tailwind CSS v4 + Firebase (Auth, Firestore, Storage, Cloud Functions) + Vitest**.

## Funcionalidades
- **Transações com Tipo separado de Categoria** (`Despesa`, `Receita`, `Transferência`), parcelamento atômico (`writeBatch`), ações em lote, comprovantes (Firebase Storage) e alertas proativos de metas.
- **Contas & Carteiras** com saldo contínuo e transferências entre contas.
- **Cartões & Faturas** com cálculo automático de ciclo de fechamento (`closingDay`), controle de limite, prorrogação em fins de semana, notificações e pagamento de fatura em lote.
- **Planejamento Integrado:** Calendário de vencimentos (próximos 7 dias), Cofrinhos com rendimento CDI acumulado, Assinaturas recorrentes, Empréstimos (A Receber / A Pagar com juros simples ou compostos / Tabela Price) e Regras de Categorização Automática.
- **Gestor Mágico & Consultor Gemini:** CRUD por linguagem natural, perguntas consultivas sobre seus gastos, comando por voz (Web Speech API) e leitura de fotos de cupons fiscais.
- **Importação & Backup:** CSV, PDF, Open Finance (Pluggy.ai) com **deduplicação automática**, exportação PDF/CSV/JSON e restauração de backup JSON.
- **Finanças Partilhadas:** espaços de até 2 membros com identificação de autor e divisão 50/50.
- **Segurança & UX:** Regras Firestore restritivas, sanitização XSS (`esc()`), PIN com hash SHA-256 + reautenticação, Cloud Functions proxy para segredos, Modo Escuro, Modo Privacidade (`👁️`) e PWA instalável.

## Como rodar localmente

```bash
# 1. Instalar dependências
npm install

# 2. Configurar variáveis de ambiente
cp .env.example .env.local
# Preencha VITE_FIREBASE_* no .env.local

# 3. Rodar em desenvolvimento
npm run dev

# 4. Rodar testes automatizados
npm test

# 5. Build de produção
npm run build
```

## Deploy Firebase (Hosting + Rules + Cloud Functions)

```bash
firebase functions:secrets:set GEMINI_API_KEY
firebase functions:secrets:set PLUGGY_CLIENT_ID
firebase functions:secrets:set PLUGGY_CLIENT_SECRET
firebase functions:secrets:set ADMIN_EMAILS_LIST

npm run build
firebase deploy
```
