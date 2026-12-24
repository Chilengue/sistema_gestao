// routes/index.tsx — screens of the store application.
// (components, not elements already created: screens re-render when the language changes)
// Routes with `menu: true` only exist if the role has that page in its menu (routes/menus.ts).
import type { ComponentType } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Dashboard from '@/pages/dashboard/Dashboard';
// point of sale
import PointOfSale from '@/pages/pos/PointOfSale';
import Quotes from '@/pages/pos/Quotes';
import Reservations from '@/pages/pos/Reservations';
import CashRegister from '@/pages/pos/CashRegister';
import Sales from '@/pages/pos/Sales';
// inventory
import Products from '@/pages/inventory/Products';
import Stock from '@/pages/inventory/Stock';
import Purchases from '@/pages/inventory/Purchases';
import Suppliers from '@/pages/inventory/Suppliers';
// management
import Customers from '@/pages/management/Customers';
import Finance from '@/pages/management/Finance';
import Accounting from '@/pages/management/Accounting';
import Reports from '@/pages/management/Reports';
import Settings from '@/pages/management/Settings';

interface Route { path: string; screen: ComponentType; menu?: boolean }

const ROUTES: Route[] = [
    { path: '/', screen: Dashboard, menu: true },
    { path: '/sell', screen: PointOfSale },
    { path: '/quotes', screen: Quotes, menu: true },
    { path: '/reservations', screen: Reservations, menu: true },
    { path: '/cash-register', screen: CashRegister, menu: true },
    { path: '/sales', screen: Sales, menu: true },
    { path: '/customers', screen: Customers, menu: true },
    { path: '/finance', screen: Finance, menu: true },
    { path: '/accounting', screen: Accounting, menu: true },
    { path: '/reports', screen: Reports, menu: true },
    { path: '/products', screen: Products, menu: true },
    { path: '/stock', screen: Stock, menu: true },
    { path: '/purchases', screen: Purchases, menu: true },
    { path: '/suppliers', screen: Suppliers, menu: true },
    { path: '/settings', screen: Settings, menu: true },
];

/** `can(route)`: the page is in this user's menu. */
export default function CompanyRoutes({ can }: { can: (route: string) => boolean }) {
    return (
        <Routes>
            {ROUTES.filter((r) => !r.menu || can(r.path)).map((r) => <Route key={r.path} path={r.path} element={<r.screen />} />)}
            {/* the cashier has no home page: they open straight on the sale */}
            <Route path="*" element={<Navigate to={can('/') ? '/' : '/sell'} replace />} />
        </Routes>
    );
}
