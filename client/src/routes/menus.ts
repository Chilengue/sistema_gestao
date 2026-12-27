// routes/menus.ts — o menu lateral da aplicação web (Balcão / Armazém / Gestão), por tipo de negócio e perfil.
// A farmácia chama "Medicamentos" aos produtos e tem também "Validades".
import {
    BarChart3,
    Boxes,
    Calculator,
    CalendarClock,
    ClipboardList,
    FileText,
    Landmark,
    LayoutDashboard,
    Package,
    Pill,
    Receipt,
    Settings,
    ShoppingCart,
    Truck,
    Users,
    Wallet,
    CalendarCheck,
    LifeBuoy,
    ChefHat,
    ClipboardCheck,
    UtensilsCrossed,
    Star,
    TrendingUp,
    type LucideIcon,
} from 'lucide-react';
import type { Role, Type } from '@/shared/contexts/SessionContext';

export interface ItemMenu {
    route: string;
    name: string;
    icon: LucideIcon;
    group: string;
    roles: Role[];
}

const ALL: Role[] = ['admin', 'gerente', 'operador'];
const MANAGEMENT: Role[] = ['admin', 'gerente'];

/** Restaurante e lanchonete (com nomes mais curtos): Pedidos e Cozinha no lugar de Orçamentos/Reservas; o "Cardápio" é a lista de pratos e bebidas. */
function menuRestaurant(role: Role, snack = false): ItemMenu[] {
    const room = snack ? 'Balcão' : 'Sala e balcão';
    const menu = snack ? 'Menu' : 'Cardápio';
    const items: ItemMenu[] = [
        { route: '/', name: 'Início', icon: LayoutDashboard, group: '', roles: ALL },
        { route: '/orders', name: 'Pedidos', icon: ClipboardCheck, group: room, roles: ALL },
        { route: '/kitchen', name: 'Cozinha', icon: ChefHat, group: room, roles: ALL },
        { route: '/sell', name: snack ? 'Vender' : 'Venda rápida', icon: ShoppingCart, group: room, roles: ALL },
        { route: '/cash-register', name: 'Caixa', icon: Wallet, group: room, roles: ALL },
        { route: '/sales', name: 'Vendas feitas', icon: Receipt, group: room, roles: ALL },
        { route: '/daily-menu', name: 'Menu do dia', icon: Star, group: menu, roles: ALL },
        { route: '/products', name: menu, icon: UtensilsCrossed, group: menu, roles: MANAGEMENT },
        { route: '/stock', name: 'Stock', icon: Boxes, group: menu, roles: MANAGEMENT },
        { route: '/purchases', name: 'Compras', icon: ClipboardList, group: menu, roles: MANAGEMENT },
        { route: '/suppliers', name: 'Fornecedores', icon: Truck, group: menu, roles: MANAGEMENT },
        { route: '/customers', name: 'Clientes', icon: Users, group: 'Gestão', roles: ALL },
        { route: '/finance', name: 'Financeiro', icon: Landmark, group: 'Gestão', roles: ALL },
        { route: '/accounting', name: 'Contabilidade', icon: Calculator, group: 'Gestão', roles: MANAGEMENT },
        { route: '/analysis', name: 'Análise', icon: TrendingUp, group: 'Gestão', roles: MANAGEMENT },
        { route: '/reports', name: 'Relatórios', icon: BarChart3, group: 'Gestão', roles: ALL },
        { route: '/settings', name: 'Configurações', icon: Settings, group: 'Gestão', roles: ['admin'] },
        { route: '/support', name: 'Ajuda e suporte', icon: LifeBuoy, group: 'Gestão', roles: ALL },
    ];
    return items.filter((i) => i.roles.includes(role));
}

export function menuFrom(type: Type, role: Role): ItemMenu[] {
    if (type === 'restaurante') return menuRestaurant(role);
    if (type === 'lanchonete') return menuRestaurant(role, true);
    const pharm = type === 'farmacia';
    const items: (ItemMenu | false)[] = [
        { route: '/', name: 'Início', icon: LayoutDashboard, group: '', roles: ALL },
        { route: '/sell', name: 'Vender', icon: ShoppingCart, group: 'Balcão', roles: ALL },
        { route: '/quotes', name: pharm ? 'Proformas' : 'Cotações', icon: FileText, group: 'Balcão', roles: ALL },
        { route: '/reservations', name: 'Reservas', icon: CalendarCheck, group: 'Balcão', roles: ALL },
        { route: '/cash-register', name: 'Caixa', icon: Wallet, group: 'Balcão', roles: ALL },
        { route: '/sales', name: 'Vendas feitas', icon: Receipt, group: 'Balcão', roles: ALL },
        {
            route: '/products',
            name: pharm ? 'Medicamentos' : 'Produtos',
            icon: pharm ? Pill : Package,
            group: 'Armazém',
            roles: MANAGEMENT,
        },
        { route: '/stock', name: 'Stock', icon: Boxes, group: 'Armazém', roles: MANAGEMENT },
        pharm && { route: '/expiries', name: 'Validades', icon: CalendarClock, group: 'Armazém', roles: MANAGEMENT },
        { route: '/purchases', name: 'Compras', icon: ClipboardList, group: 'Armazém', roles: MANAGEMENT },
        { route: '/suppliers', name: 'Fornecedores', icon: Truck, group: 'Armazém', roles: MANAGEMENT },
        { route: '/customers', name: 'Clientes', icon: Users, group: 'Gestão', roles: ALL },
        { route: '/finance', name: 'Financeiro', icon: Landmark, group: 'Gestão', roles: ALL },
        { route: '/accounting', name: 'Contabilidade', icon: Calculator, group: 'Gestão', roles: MANAGEMENT },
        { route: '/analysis', name: 'Análise', icon: TrendingUp, group: 'Gestão', roles: MANAGEMENT },
        { route: '/reports', name: 'Relatórios', icon: BarChart3, group: 'Gestão', roles: ALL },
        { route: '/settings', name: 'Configurações', icon: Settings, group: 'Gestão', roles: ['admin'] },
        { route: '/support', name: 'Ajuda e suporte', icon: LifeBuoy, group: 'Gestão', roles: ALL },
    ];
    return items.filter((i): i is ItemMenu => !!i && i.roles.includes(role));
}
