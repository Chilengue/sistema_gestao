// App.tsx — aplicação web das empresas: menu lateral (Balcão / Armazém / Gestão), barra de topo com avisos
// e conta do utilizador. O painel da plataforma vive em /plataforma e a página dos clientes do restaurante em /r/….
import { Link, Navigate, useLocation } from 'react-router-dom';
import { caminhoNewOne } from '@/routes/legacy-routes';
import { Hamburger, Hammer, LifeBuoy, Pill, Store, UtensilsCrossed } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { menuFrom } from '@/routes/menus';
import RoutesCompany from '@/routes';
import { nameRole } from '@/shared/utils/formatting';
import Layout from '@/shared/components/Layout';
import Notifications from '@/shared/components/Notifications';
import CalculatorPanel from '@/shared/components/CalculatorPanel';
import LanguageSelector from '@/shared/components/LanguageSelector';
import AppearanceSelector from '@/shared/components/AppearanceSelector';
import { useLanguage } from '@/shared/i18n';
import { LinksAccount } from '@/shared/components/MyAccount';
import SignIn from '@/pages/auth/SignIn';
import Support from '@/pages/management/Support';
import LicenseBanner from '@/shared/components/LicenseBanner';
import PlatformApp from '@/pages/platform/PlatformApp';
import CustomerPortal from '@/pages/public/CustomerPortal';

const ICON = { farmacia: Pill, ferragem: Hammer, comercio: Store, restaurante: UtensilsCrossed, lanchonete: Hamburger };
const SUB = { farmacia: 'Farmácia', ferragem: 'Ferragem', comercio: 'Comércio', restaurante: 'Restaurante', lanchonete: 'Lanchonete' };

// limpa o zoom próprio de versões antigas (o zoom é o do navegador)
try {
    localStorage.removeItem('zoom');
} catch {
    /* sem armazenamento */
}

export default function App() {
    const local = useLocation();
    // favoritos com os endereços antigos em português (/vender → /sell)
    const new_one = caminhoNewOne(local.pathname);
    if (new_one !== local.pathname) return <Navigate to={new_one + local.search} replace />;
    if (local.pathname.startsWith('/platform')) return <PlatformApp />;
    if (local.pathname.startsWith('/r/')) return <CustomerPortal slug={decodeURIComponent(local.pathname.split('/')[2] || '')} />;
    return <AppCompany />;
}

function AppCompany() {
    const { session, loading, sign_out } = useSession();
    const { t } = useLanguage(); // ao mudar de idioma toda a aplicação volta a desenhar-se

    if (loading) return <div className="carregar">{t('A abrir…')}</div>;
    if (!session) return <SignIn />;

    const { company, user } = session;
    const menu = menuFrom(company.type, user.role).map((m) => ({ ...m, name: t(m.name), group: m.group && t(m.group) }));
    const can = (route: string) => menu.some((m) => m.route === route);
    const main = company.type === 'restaurante' || company.type === 'lanchonete' ? '/orders' : '/sell';
    const groups = [...new Set(menu.map((m) => m.group))].map((g) => ({
        title: g,
        items: menu.filter((m) => m.group === g).map((m) => ({ ...m, highlight: m.route === main })),
    }));

    return (
        <Layout
            brand={{ icon: ICON[company.type], name: company.name, sub: t(SUB[company.type]), logo: company.config.receipt.icon }}
            groups={groups}
            root="/"
            user={{ name: user.name, photo: user.photo, detail: `${nameRole(user.role, company.type)} · ${user.user}` }}
            actionsTop={
                <>
                    <AppearanceSelector colorCompany={company.colors.menu} />
                    <LanguageSelector />
                    <CalculatorPanel rateIva={company.config.receipt.iva} />
                    <Notifications />
                </>
            }
            menuUser={
                <>
                    <LinksAccount />
                    <Link to="/support">
                        <LifeBuoy size={15} />
                        {t('Ajuda e suporte')}
                    </Link>
                </>
            }
            sign_out={() => {
                void sign_out();
            }}
        >
            <LicenseBanner />
            {session.license.status === 'blocked' ? <Support blocked /> : <RoutesCompany can={can} />}
        </Layout>
    );
}
