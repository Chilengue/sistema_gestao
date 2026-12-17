// routes/rotas-antigas.ts — gerado: endereços antigos (português) → novos (inglês), para favoritos e versões em cache continuarem a funcionar.
export const SEGMENTS_OLD: Record<string, string> = {
    plataforma: 'platform',
    publico: 'public',
    empresa: 'company',
    utilizadores: 'users',
    clientes: 'customers',
    produtos: 'products',
    categorias: 'categories',
    fornecedores: 'suppliers',
    vendas: 'sales',
    orcamentos: 'quotes',
    reservas: 'reservations',
    caixa: 'cash-register',
    compras: 'purchases',
    financeiro: 'finance',
    relatorios: 'reports',
    notificacoes: 'notifications',
    assinatura: 'subscription',
    restaurante: 'restaurant',
    ficheiros: 'files',
    acessos: 'access-logs',
    conta: 'account',
    painel: 'dashboard',
    saude: 'health',
    vender: 'sell',
    pedidos: 'orders',
    cozinha: 'kitchen',
    configuracoes: 'settings',
    cobranca: 'billing',
    'menu-dia': 'daily-menu',
    validades: 'expiries',
    empresas: 'companies',
    pagamentos: 'payments',
    suporte: 'support',
    auditoria: 'audit',
    abater: 'write-off',
    abrir: 'open',
    fechar: 'close',
    acoes: 'actions',
    actual: 'current',
    ajustes: 'adjustments',
    anular: 'void',
    ativo: 'active',
    cancelar: 'cancel',
    cobrar: 'charge',
    confirmar: 'confirm',
    copiar: 'copy',
    cores: 'colors',
    disco: 'storage',
    disponivel: 'available',
    entradas: 'entries',
    entrar: 'login',
    sair: 'logout',
    registar: 'register',
    estado: 'status',
    eu: 'me',
    fluxo: 'cash-flow',
    foto: 'photo',
    levantar: 'pick-up',
    localizacao: 'location',
    lotes: 'batches',
    'minha-senha': 'my-password',
    movimentos: 'movements',
    opcoes: 'options',
    pagamento: 'payment',
    pagar: 'payables',
    preco: 'price',
    recibo: 'receipt',
    rejeitar: 'reject',
    repor: 'reset',
    'repor-senha': 'reset-password',
    responder: 'reply',
    sangria: 'withdrawal',
    suprimento: 'deposit',
    sugestao: 'suggestion',
    terminar: 'terminate',
    'terminar-sessoes': 'terminate-sessions',
    verificar: 'check',
    'vendas-dia': 'sales-by-day',
    'vendas-produto': 'sales-by-product',
    'vendas-unidade': 'sales-by-unit',
    'vendas-categoria': 'margin-by-category',
    'vendas-vendedor': 'sales-by-seller',
    'vendas-pagamento': 'payment-methods',
    'vendas-lista': 'sales-list',
    'clientes-top': 'top-customers',
    'stock-valor': 'stock-value',
    'stock-reposicao': 'restock-list',
    'stock-movimentos': 'stock-movements',
    caixas: 'cash-sessions',
    despesas: 'expenses',
};

/** Traduz um caminho antigo em português (ex.: /vendas/3/cancelar) para o novo em inglês (/sales/3/cancel). */
export function caminhoNewOne(caminho: string): string {
    let previous = '';
    return caminho
        .split('/')
        .map((p, i, parts) => {
            if (!p) return p;
            // o nome do restaurante no endereço (/r/<slug>, /publico/<slug>) nunca é traduzido
            if (i === 2 && ['r', 'publico', 'public'].includes(parts[1])) {
                previous = p;
                return p;
            }
            const new_one =
                p === 'receber'
                    ? ['financeiro', 'relatorios', 'finance', 'reports', ''].includes(previous)
                        ? 'receivables'
                        : 'receive'
                    : Object.hasOwn(SEGMENTS_OLD, p)
                      ? SEGMENTS_OLD[p]
                      : p;
            previous = p;
            return new_one;
        })
        .join('/');
}
