// App.tsx — the store application: side menu (Point of sale / Inventory / Management), top bar with notices
// and the user account. No plans or licences: the software belongs to the store.
import { Store, UtensilsCrossed } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useSession } from '@/shared/contexts/SessionContext';
import { menuFor } from '@/routes/menus';
import CompanyRoutes from '@/routes';
import { roleName } from '@/shared/utils/format';
import AppLayout from '@/shared/components/AppLayout';
import Notifications from '@/shared/components/Notifications';
import CalculatorMenu from '@/shared/components/Calculator';
import LanguageSelector from '@/shared/components/LanguageSelector';
import AppearanceSelector from '@/shared/components/AppearanceSelector';
import { useLanguage } from '@/shared/i18n';
import { AccountLinks } from '@/shared/components/MyAccount';
import SignIn from '@/pages/auth/SignIn';
import ErrorBoundary from '@/shared/components/ErrorBoundary';

export default function App() {
    const local = useLocation();
    const { session, loading, signOut } = useSession();
    const { t } = useLanguage();   // when the language changes the whole application re-renders

    if (loading) return <div className="carregar">{t('A abrir…')}</div>;
    if (!session) return <SignIn />;

    const { company, user } = session;
    const menu = menuFor(company.type, user.role).map((m) => ({ ...m, name: t(m.name), group: m.group && t(m.group) }));
    const can = (route: string) => menu.some((m) => m.route === route);
    const groups = [...new Set(menu.map((m) => m.group))].map((g) => ({
        title: g, items: menu.filter((m) => m.group === g).map((m) => ({ ...m, accent: m.route === '/sell' })),
    }));

    return (
        <AppLayout
            brand={{ icon: company.type === 'snackbar' ? UtensilsCrossed : Store, name: company.name, sub: t(company.type === 'snackbar' ? 'Lanchonete / takeaway' : 'Comércio'), logo: company.config.receipt.icon }}
            groups={groups} root="/"
            user={{ name: user.name, photo: user.photo, details: `${roleName(user.role, company.type)} · ${user.username}` }}
            topActions={<><AppearanceSelector companyColor={company.colors.menu} /><LanguageSelector /><CalculatorMenu vatRate={company.config.receipt.vat} /><Notifications /></>}
            userMenu={<AccountLinks />}
            signOut={() => { void signOut(); }}>
            <ErrorBoundary key={local.pathname}><CompanyRoutes can={can} /></ErrorBoundary>
        </AppLayout>
    );
}
