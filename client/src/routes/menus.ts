// routes/menus.ts — the store side menu (Point of sale / Inventory / Management), depending on the role.
import {
    BarChart3, Boxes, ClipboardList, FileText, Landmark, LayoutDashboard, Package, Receipt,
    Settings, ShoppingCart, Truck, Users, Wallet, CalendarCheck, type LucideIcon,
} from 'lucide-react';
import type { Role, Type } from '@/shared/contexts/SessionContext';

export interface ItemMenu { route: string; name: string; icon: LucideIcon; group: string; roles: Role[] }

const ALL: Role[] = ['admin', 'manager', 'operator'];
const MANAGEMENT: Role[] = ['admin', 'manager'];

// The cashier (operator) only sells: one screen, "4 em 1" (sell, returns, cash register, today's sales).
// No dashboard, history or reports: what they sold yesterday is not shown.
const ITEMS: ItemMenu[] = [
    { route: '/', name: 'Início', icon: LayoutDashboard, group: '', roles: MANAGEMENT },
    { route: '/sell', name: 'Vender', icon: ShoppingCart, group: 'Balcão', roles: ALL },
    { route: '/quotes', name: 'Cotações', icon: FileText, group: 'Balcão', roles: MANAGEMENT },
    { route: '/reservations', name: 'Reservas', icon: CalendarCheck, group: 'Balcão', roles: MANAGEMENT },
    { route: '/cash-register', name: 'Caixa', icon: Wallet, group: 'Balcão', roles: MANAGEMENT },
    { route: '/sales', name: 'Vendas feitas', icon: Receipt, group: 'Balcão', roles: MANAGEMENT },
    { route: '/products', name: 'Produtos', icon: Package, group: 'Armazém', roles: MANAGEMENT },
    { route: '/stock', name: 'Stock', icon: Boxes, group: 'Armazém', roles: MANAGEMENT },
    { route: '/purchases', name: 'Compras', icon: ClipboardList, group: 'Armazém', roles: MANAGEMENT },
    { route: '/suppliers', name: 'Fornecedores', icon: Truck, group: 'Armazém', roles: MANAGEMENT },
    { route: '/customers', name: 'Clientes', icon: Users, group: 'Gestão', roles: MANAGEMENT },
    { route: '/finance', name: 'Financeiro', icon: Landmark, group: 'Gestão', roles: MANAGEMENT },
    { route: '/reports', name: 'Relatórios', icon: BarChart3, group: 'Gestão', roles: MANAGEMENT },
    { route: '/settings', name: 'Configurações', icon: Settings, group: 'Gestão', roles: ['admin'] },
];

export function menuFor(_type: Type, role: Role): ItemMenu[] {
    return ITEMS.filter((i) => i.roles.includes(role));
}
