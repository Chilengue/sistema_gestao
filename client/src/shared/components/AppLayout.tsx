// shared/components/AppLayout.tsx — page layout: side menu + top bar.
//
// Desktop: fixed side menu (can collapse to icons only; the choice is kept in the browser).
// Phone / tablet: the menu opens on top with the ☰ button and closes when a page is chosen, on tapping outside or with Esc.
// The top bar shows the current page, the notices and the user menu (help, sign out).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Avatar, Icon } from './Icons';
import { useLanguage } from '@/shared/i18n';
import { ChevronDown, LogOut, Menu as IconeMenu, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from 'lucide-react';

export interface MenuLink { route: string; name: string; icon: LucideIcon; accent?: boolean }
export interface MenuGroup { title: string; items: MenuLink[] }

interface Props {
    brand: { icon: LucideIcon; name: string; sub: string; logo?: string };   // logo: company logo (photo "img:<id>" or emoji)
    groups: MenuGroup[];
    root: string;                                   // route of the home page ('/' or '/platform')
    user: { name: string; details: string; photo?: string };
    topActions?: ReactNode;                          // e.g. the notifications bell
    userMenu?: ReactNode;                     // extra links in the user menu
    signOut: () => void;
    children: ReactNode;
}

function readCollapsed() { try { return localStorage.getItem('menu-recolhido') === '1'; } catch { return false; } }

export default function AppLayout({ brand, groups, root, user, topActions, userMenu, signOut, children }: Props) {
    const local = useLocation();
    const { t } = useLanguage();
    const [collapsed, setCollapsed] = useState(readCollapsed);
    const [open, setOpen] = useState(false);          // menu on phones
    const [openAccount, setOpenAccount] = useState(false);
    const accountRef = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLElement>(null);

    const collapse = () => setCollapsed((v) => { try { localStorage.setItem('menu-recolhido', v ? '0' : '1'); } catch { /* */ } return !v; });

    // page change: closes the phone menu and scrolls back to the top
    useEffect(() => { setOpen(false); setOpenAccount(false); content.current?.scrollTo(0, 0); }, [local.pathname]);
    // Esc closes the menu; "/" jumps to the page's search box (like on websites)
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { setOpen(false); setOpenAccount(false); return; }
            const target = e.target as HTMLElement;
            const writing = target.closest('input, textarea, select, [contenteditable="true"]');
            if (e.key === '/' && !writing && !e.ctrlKey && !e.metaKey && !document.querySelector('.fundo-modal')) {
                const field = document.querySelector<HTMLInputElement>('.conteudo .pesquisa input');
                if (field) { e.preventDefault(); field.focus(); field.select(); }
            }
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, []);
    useEffect(() => {
        const outside = (e: MouseEvent) => { if (accountRef.current && !accountRef.current.contains(e.target as Node)) setOpenAccount(false); };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, []);
    // with the menu open on a phone, the page behind does not scroll
    useEffect(() => { document.body.classList.toggle('sem-deslizar', open); }, [open]);

    // current page (for the top bar title and the browser tab)
    const all = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })));
    const current = all.find((i) => (i.route === root ? local.pathname === root : local.pathname.startsWith(i.route))) || all[0];
    useEffect(() => { document.title = `${current?.name || t('Início')} · ${brand.name}`; }, [current?.name, brand.name]);

    const Brand = brand.icon;
    return (
        <div className={`app ${collapsed ? 'recolhido' : ''} ${open ? 'menu-aberto' : ''}`}>
            <div className="menu-sombra" onClick={() => setOpen(false)} />
            <nav className="menu" aria-label={t('Menu principal')}>
                <div className="marca">
                    {brand.logo ? <Icon value={brand.logo} className="marca-icone marca-logo" /> : <div className="marca-icone"><Brand size={20} /></div>}
                    <div className="cresce" style={{ minWidth: 0 }}>
                        <div className="marca-nome" title={brand.name}>{brand.name}</div>
                        <div className="marca-tipo">{brand.sub}</div>
                    </div>
                    <button className="recolher so-movel" onClick={() => setOpen(false)} aria-label={t('Fechar o menu')}><X size={16} /></button>
                </div>
                <div className="menu-itens">
                    {groups.map((g) => (
                        <div key={g.title || 'start'}>
                            {g.title && <div className="menu-grupo">{g.title}</div>}
                            {g.items.map((m) => (
                                <NavLink key={m.route} to={m.route} end={m.route === root} className={m.accent ? 'destaque-vender' : ''} title={collapsed ? m.name : undefined}>
                                    <m.icon size={17} /><span className="cresce">{m.name}</span>
                                </NavLink>
                            ))}
                        </div>
                    ))}
                </div>
                <button className="menu-encolher so-computador" onClick={collapse} title={collapsed ? t('Mostrar o menu') : t('Encolher o menu')}>
                    {collapsed ? <PanelLeftOpen size={16} /> : <><PanelLeftClose size={16} /><span>{t('Encolher menu')}</span></>}
                </button>
            </nav>

            <div className="principal">
                <header className="topo">
                    <button className="topo-bt so-movel" onClick={() => setOpen(true)} aria-label={t('Abrir o menu')}><IconeMenu size={20} /></button>
                    <div className="topo-titulo cresce">
                        {current?.group && <span className="topo-grupo">{current.group}</span>}
                        <b>{current?.name}</b>
                    </div>
                    {topActions}
                    <div className="conta" ref={accountRef}>
                        <button className="conta-bt" onClick={() => setOpenAccount(!openAccount)} aria-expanded={openAccount}>
                            <Avatar name={user.name} photo={user.photo} />
                            <span className="conta-nome so-computador"><b>{user.name}</b><small>{user.details}</small></span>
                            <ChevronDown size={15} className="so-computador" />
                        </button>
                        {openAccount && (
                            <div className="conta-painel">
                                <div className="conta-cab"><b>{user.name}</b><span className="fraco">{user.details}</span></div>
                                {userMenu}
                                <button onClick={signOut}><LogOut size={15} />{t('Sair')}</button>
                            </div>
                        )}
                    </div>
                </header>
                <main className="conteudo" ref={content}>{children}</main>
            </div>
        </div>
    );
}
