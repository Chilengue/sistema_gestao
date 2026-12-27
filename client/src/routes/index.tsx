// routes/index.tsx — rotas (ecrãs) da aplicação das empresas.
// (componentes e não elementos já criados: ao mudar de idioma os ecrãs voltam a desenhar-se)
// As rotas com `menu: true` só existem se o perfil/tipo de negócio tiver essa página no menu (routes/menus.ts).
import type { ComponentType } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Dashboard from '@/pages/dashboard/Dashboard';
// balcão
import Sell from '@/pages/counter/Sell';
import Quotes from '@/pages/counter/Quotes';
import Reservations from '@/pages/counter/Reservations';
import CashRegister from '@/pages/counter/CashRegister';
import Sales from '@/pages/counter/Sales';
// armazém
import Products from '@/pages/warehouse/Products';
import Stock from '@/pages/warehouse/Stock';
import Expiries from '@/pages/warehouse/Expiries';
import Purchases from '@/pages/warehouse/Purchases';
import Suppliers from '@/pages/warehouse/Suppliers';
// gestão
import Customers from '@/pages/management/Customers';
import Finance from '@/pages/management/Finance';
import Accounting from '@/pages/management/Accounting';
import Analysis from '@/pages/management/Analysis';
import Reports from '@/pages/management/Reports';
import Settings from '@/pages/management/Settings';
import Support from '@/pages/management/Support';
// restaurante
import Orders from '@/pages/restaurant/Orders';
import Kitchen from '@/pages/restaurant/Kitchen';
import DailyMenu from '@/pages/restaurant/DailyMenu';

interface Route {
    caminho: string;
    screen: ComponentType;
    menu?: boolean;
}

const ROUTES: Route[] = [
    { caminho: '/', screen: Dashboard },
    { caminho: '/sell', screen: Sell },
    { caminho: '/quotes', screen: Quotes },
    { caminho: '/reservations', screen: Reservations },
    { caminho: '/cash-register', screen: CashRegister },
    { caminho: '/sales', screen: Sales },
    { caminho: '/customers', screen: Customers },
    { caminho: '/finance', screen: Finance },
    { caminho: '/reports', screen: Reports },
    { caminho: '/support', screen: Support },
    { caminho: '/accounting', screen: Accounting, menu: true },
    { caminho: '/analysis', screen: Analysis, menu: true },
    { caminho: '/products', screen: Products, menu: true },
    { caminho: '/stock', screen: Stock, menu: true },
    { caminho: '/expiries', screen: Expiries, menu: true },
    { caminho: '/purchases', screen: Purchases, menu: true },
    { caminho: '/suppliers', screen: Suppliers, menu: true },
    { caminho: '/settings', screen: Settings, menu: true },
    { caminho: '/orders', screen: Orders, menu: true },
    { caminho: '/kitchen', screen: Kitchen, menu: true },
    { caminho: '/daily-menu', screen: DailyMenu, menu: true },
];

/** `pode(rota)`: a página está no menu deste utilizador. */
export default function RoutesCompany({ can }: { can: (route: string) => boolean }) {
    return (
        <Routes>
            {ROUTES.filter((r) => !r.menu || can(r.caminho)).map((r) => (
                <Route key={r.caminho} path={r.caminho} element={<r.screen />} />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}
