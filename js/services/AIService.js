/**
 * AIService — extrai transações financeiras de texto livre ou imagem de cupom fiscal via GeminiClient.
 */
import { GeminiClient } from './GeminiClient.js';
import { matchCategorizationRule } from '../models/RuleModel.js';
import { state } from '../state.js';

export const AIService = {
    async process(text, { onSuccess, onError, onStart, onEnd, imageBase64 = null, imageMimeType = 'image/jpeg' } = {}) {
        if (!text && !imageBase64) return;
        if (onStart) onStart();

        const prompt = `Analisa o conteúdo financeiro abaixo (texto ou imagem de cupom fiscal) e retorna APENAS JSON válido, sem texto extra, sem markdown.

FORMATO OBRIGATÓRIO — sempre um objeto com array "items":
{"items":[{"desc":"nome do item","amount":0.00,"type":"expense","category":"Categoria","method":"Método","bank":"Banco","place":"Estabelecimento"}]}

REGRAS:
- "desc": nome claro do item ou serviço
- "amount": número positivo (ex: 150.00). NUNCA string.
- "type": "income" (receita/salário/rendimento) ou "expense" (despesa/compra)
- "category":
  Se expense: "Alimentação", "Transporte", "Saúde", "Lazer", "Casa", "Educação", "Vestuário", "Serviços", "Outros"
  Se income: "Salário", "Freelance", "Investimentos", "Reembolso", "Vendas", "Outros"
- "method": EXATAMENTE um de: "Dinheiro/Pix", "Cartão Débito", "Cartão", "Boleto"
- "bank": nome do banco (Nubank, Inter, Itaú, Bradesco, C6, etc.) ou ""
- "place": estabelecimento ou ""

${text ? `Texto: "${text}"` : 'Extraia os itens e o valor total deste cupom/recibo.'}`;

        try {
            const raw = await GeminiClient.generate({ prompt, imageBase64, imageMimeType });
            let data  = GeminiClient.parseJSON(raw);

            if (!data.items) {
                if (Array.isArray(data)) data = { items: data };
                else if (data.transacoes) data = { items: data.transacoes };
                else if (data.transactions) data = { items: data.transactions };
                else {
                    const arrVal = Object.values(data).find(v => Array.isArray(v));
                    if (arrVal) data = { items: arrVal };
                    else if (data.desc || data.descricao || data.amount || data.valor) data = { items: [data] };
                    else data = { items: [] };
                }
            }

            data.items = (data.items || []).map(i => {
                const desc     = i.desc || i.descricao || i.item || i.description || i.nome || 'Sem descrição';
                const rule     = matchCategorizationRule(desc, state.rules);
                const rawCat   = i.category || i.categoria || 'Outros';
                const txType   = rule?.type || (i.type === 'income' || rawCat === 'Receita' ? 'income' : 'expense');
                return {
                    desc,
                    amount:   parseFloat(i.amount || i.total || i.valor || i.value || i.preco || 0),
                    type:     txType,
                    category: rule?.category || (rawCat === 'Receita' ? 'Salário' : rawCat),
                    method:   rule?.method   || i.method || i.metodo || i.pagamento || 'Dinheiro/Pix',
                    bank:     rule?.bank     || i.bank || i.banco || '',
                    place:    i.place || i.local || ''
                };
            }).filter(i => i.amount > 0);

            if (onSuccess) await onSuccess(data);
        } catch (e) {
            console.error('Erro na ligação ao Gemini:', e);
            if (onError) onError(e);
        } finally {
            if (onEnd) onEnd();
        }
    }
};
