// shared/utils/product-icon.ts — a imagem de um produto que não tem foto nem ícone próprio.
// Ordem: o que o utilizador escolheu → o que o nome diz ("Pneu 195/65" → 🛞) → o ícone da categoria.
// É só para mostrar: nada fica gravado no produto.
import type { Type } from '@/shared/contexts/SessionContext';

type Rule = [RegExp, string];
/** Só no início de uma palavra: "cano" não apanha "mecanografia". O nome chega em minúsculas e sem acentos. */
const w = (words: string) => new RegExp(`\\b(?:${words})`);

/** Ferragem, peças de viaturas e comércio. A primeira regra que serve ganha: as mais específicas ficam em cima. */
const SHOP: Rule[] = [
    [w('fita metrica|fita-metrica|regua|trena|paquimetro'), '📏'],
    [w('esquadro|nivel de bolha'), '📐'],
    [w('oleo alimentar|azeite'), '🫒'],
    [w('oleo|lubrif|massa consist|valvulina|gasoleo|petroleo'), '🛢️'],
    [w('filtro|escape|silenciador|panela de esc'), '💨'],
    [w('calco|pastilha|travao|travoes|maxila|disco de trav'), '🛑'],
    [w('radiador|termostato|termometro|anticongel'), '🌡️'],
    [w('pneu|jante|camara de ar|roda\\b|rodas\\b'), '🛞'],
    [w('bateria|pilha'), '🔋'],
    [w('lampada|farol|farois|farolim|pisca|foco|projector|projetor|led\\b|candeeiro'), '💡'],
    [w('lanterna'), '🔦'],
    [w('cabo elec|cabo elet|tomada|ficha|extensao|interruptor|disjuntor|fio elec|fio elet|alternador'), '🔌'],
    [w('retrovisor|espelho'), '🪞'],
    [w('para-brisa|parabrisa|para brisa|vidro|janela'), '🪟'],
    [w('chave de fenda|chave de estrela|chave philips|chave phillips'), '🪛'],
    [w('fechadura|cadeado|trinco'), '🔒'],
    [w('chave'), '🔧'],
    [w('alicate|torques|grampo|torno'), '🗜️'],
    [w('martelo|marreta|maceta'), '🔨'],
    [w('serrote|serra\\b|disco de cort|rebarbadora'), '🪚'],
    [w('machado|catana'), '🪓'],
    [w('picareta|enxada|pa\\b|pas\\b'), '⛏️'],
    [w('escada|escadote'), '🪜'],
    [w('parafuso|porca|anilha|rebite|bucha|rosca|rotula|rolamento|terminal de dir'), '🔩'],
    [w('prego'), '📌'],
    [w('corrente|cadeia|varao|ferro\\b|arame|rede\\b'), '⛓️'],
    [w('gancho|dobradica|abracadeira|bracadeira'), '🪝'],
    [
        w(
            'amortecedor|mola|embraiagem|embreagem|prato de|correia|motor|pistao|segmento|junta|bomba de|carburador|vela de|velas de|injector|injetor',
        ),
        '⚙️',
    ],
    [w('cimento|bloco|tijolo|argamassa|cola de moz'), '🧱'],
    [w('areia|brita|pedra'), '🪨'],
    [w('chapa|telha|zinco'), '🏠'],
    [w('porta\\b|portas\\b'), '🚪'],
    [w('madeira|barrote|contraplac|tabua|prancha'), '🪵'],
    [w('pincel|trincha|rolo de pint|rolo para pint'), '🖌️'],
    [w('tinta|verniz|esmalte|primario|diluente'), '🎨'],
    [w('torneira|tubo|cano\\b|canos\\b|joelho|uniao|valvula|te pvc|pvc'), '🚰'],
    [w('chuveiro'), '🚿'],
    [w('sanita|autoclismo|retrete'), '🚽'],
    [w('lavatorio|banheira'), '🛁'],
    [w('balde|bacia'), '🪣'],
    [w('luva'), '🧤'],
    [w('capacete'), '⛑️'],
    [w('colete'), '🦺'],
    [w('oculos'), '🥽'],
    [w('bota'), '🥾'],
    [w('extintor'), '🧯'],
    [w('mangueira|adubo|semente'), '🌱'],
    [w('vassoura|esfregona'), '🧹'],
    [w('ima\\b|iman\\b'), '🧲'],
    [w('arroz'), '🍚'],
    [w('feijao'), '🫘'],
    [w('acucar|sal\\b'), '🧂'],
    [w('farinha|milho'), '🌽'],
    [w('massa|esparguete'), '🍝'],
    [w('pao\\b'), '🍞'],
    [w('leite|iogurte'), '🥛'],
    [w('ovo\\b|ovos\\b'), '🥚'],
    [w('agua'), '💧'],
    [w('cerveja'), '🍺'],
    [w('vinho'), '🍷'],
    [w('refresco|coca-cola|coca cola|fanta|sprite|sumo'), '🥤'],
    [w('cafe\\b'), '☕'],
    [w('cha\\b'), '🍵'],
    [w('bolacha|biscoito'), '🍪'],
    [w('sabao|sabonete|detergente'), '🧼'],
    [w('esponja'), '🧽'],
    [w('papel higi|guardanapo'), '🧻'],
    [w('telemovel|celular'), '📱'],
    [w('auricular|auscultador'), '🎧'],
    [w('caderno'), '📒'],
    [w('caneta|esferografica'), '🖊️'],
    [w('lapis'), '✏️'],
    [w('camisa|camiseta|t-shirt'), '👕'],
    [w('calca\\b|calcas\\b'), '👖'],
    [w('sapato|sapatilha|tenis\\b'), '👟'],
];
const FOOD: Rule[] = [
    [w('hamburguer'), '🍔'],
    [w('pizza'), '🍕'],
    [w('cachorro'), '🌭'],
    [w('sandes|sanduiche|tosta|prego no pao'), '🥪'],
    [w('frango|galinha'), '🍗'],
    [w('batata'), '🍟'],
    [w('camarao|gamba'), '🦐'],
    [w('lagosta'), '🦞'],
    [w('caranguejo'), '🦀'],
    [w('lula'), '🦑'],
    [w('polvo'), '🐙'],
    [w('peixe|carapau|garoupa|bacalhau|atum'), '🐟'],
    [w('bife|carne|costeleta|vaca'), '🥩'],
    [w('caril|matapa|feijoada'), '🍛'],
    [w('sopa|caldo'), '🍲'],
    [w('salada'), '🥗'],
    [w('arroz'), '🍚'],
    [w('massa|esparguete|lasanha'), '🍝'],
    [w('ovo\\b|ovos\\b|omelete'), '🍳'],
    [w('bolo|torta'), '🍰'],
    [w('gelado|sorvete'), '🍨'],
    [w('pudim|mousse'), '🍮'],
    [w('agua'), '💧'],
    [w('cerveja|2m\\b|laurentina|manica'), '🍺'],
    [w('vinho'), '🍷'],
    [w('sumo|batido'), '🧃'],
    [w('coca-cola|coca cola|fanta|sprite|refresco'), '🥤'],
    [w('cafe\\b|galao'), '☕'],
    [w('cha\\b'), '🍵'],
];
const RULES: Record<Type, Rule[]> = {
    ferragem: SHOP,
    comercio: SHOP,
    restaurante: FOOD,
    lanchonete: FOOD,
    farmacia: [], // um medicamento não se adivinha pelo nome: usa-se a categoria
};

export function iconFromName(name: string, type: Type): string {
    const n = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    return RULES[type].find(([r]) => r.test(n))?.[1] || '';
}

export const productIcon = (p: { name: string; icon: string }, type: Type, categoryIcon = '') =>
    p.icon || iconFromName(p.name, type) || categoryIcon;
