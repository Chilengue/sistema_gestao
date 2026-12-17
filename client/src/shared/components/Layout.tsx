// shared/components/Estrutura.tsx — estrutura das páginas web: menu lateral + barra de topo.
//
// Computador: menu lateral fixo (pode encolher para só ícones; a escolha fica guardada no navegador).
// Telemóvel / tablet: o menu abre por cima com o botão ☰ e fecha ao escolher uma página, ao tocar fora ou com Esc.
// A barra de topo mostra a página actual, os avisos e o menu do utilizador (ajuda, sair).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Avatar, Icon } from './Icons';
import { useLanguage } from '@/shared/i18n';
import { ChevronDown, LogOut, Menu as IconeMenu, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from 'lucide-react';

export interface ConnectionMenu {
    route: string;
    name: string;
    icon: LucideIcon;
    highlight?: boolean;
}
export interface GroupMenu {
    title: string;
    items: ConnectionMenu[];
}

interface Props {
    brand: { icon: LucideIcon; name: string; sub: string; logo?: string }; // logo: logótipo da empresa (foto "img:<id>" ou emoji)
    groups: GroupMenu[];
    root: string; // rota da página inicial ('/' ou '/platform')
    user: { name: string; detail: string; photo?: string };
    actionsTop?: ReactNode; // ex.: o sino de avisos
    menuUser?: ReactNode; // ligações extra no menu do utilizador
    sign_out: () => void;
    children: ReactNode;
}

function readCollapsed() {
    try {
        return localStorage.getItem('menu-recolhido') === '1';
    } catch {
        return false;
    }
}

export default function Layout({ brand, groups, root, user, actionsTop, menuUser, sign_out, children }: Props) {
    const local = useLocation();
    const { t } = useLanguage();
    const [collapsed, setCollapsed] = useState(readCollapsed);
    const [is_open, setIsOpen] = useState(false); // menu no telemóvel
    const [accountIsOpen, setAccountIsOpen] = useState(false);
    const refAccount = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLElement>(null);

    const collapse = () =>
        setCollapsed((v) => {
            try {
                localStorage.setItem('menu-recolhido', v ? '0' : '1');
            } catch {
                /* */
            }
            return !v;
        });

    // mudar de página: fecha o menu do telemóvel e volta ao topo
    useEffect(() => {
        setIsOpen(false);
        setAccountIsOpen(false);
        content.current?.scrollTo(0, 0);
    }, [local.pathname]);
    // Esc fecha o menu; "/" vai para a caixa de pesquisa da página (como nos sites)
    useEffect(() => {
        const key_press = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsOpen(false);
                setAccountIsOpen(false);
                return;
            }
            const target = e.target as HTMLElement;
            const aWrite = target.closest('input, textarea, select, [contenteditable="true"]');
            if (e.key === '/' && !aWrite && !e.ctrlKey && !e.metaKey && !document.querySelector('.fundo-modal')) {
                const field = document.querySelector<HTMLInputElement>('.conteudo .pesquisa input');
                if (field) {
                    e.preventDefault();
                    field.focus();
                    field.select();
                }
            }
        };
        window.addEventListener('keydown', key_press);
        return () => window.removeEventListener('keydown', key_press);
    }, []);
    useEffect(() => {
        const outside = (e: MouseEvent) => {
            if (refAccount.current && !refAccount.current.contains(e.target as Node)) setAccountIsOpen(false);
        };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, []);
    // com o menu aberto no telemóvel, a página por trás não desliza
    useEffect(() => {
        document.body.classList.toggle('sem-deslizar', is_open);
    }, [is_open]);

    // página actual (para o título da barra de topo e do separador do navegador)
    const all_of = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })));
    const current = all_of.find((i) => (i.route === root ? local.pathname === root : local.pathname.startsWith(i.route))) || all_of[0];
    useEffect(() => {
        document.title = `${current?.name || t('Início')} · ${brand.name}`;
    }, [current?.name, brand.name]);

    const Brand = brand.icon;
    return (
        <div className={`app ${collapsed ? 'recolhido' : ''} ${is_open ? 'menu-aberto' : ''}`}>
            <div className="menu-sombra" onClick={() => setIsOpen(false)} />
            <nav className="menu" aria-label={t('Menu principal')}>
                <div className="marca">
                    {brand.logo ? (
                        <Icon value={brand.logo} className="marca-icone marca-logo" />
                    ) : (
                        <div className="marca-icone">
                            <Brand size={20} />
                        </div>
                    )}
                    <div className="cresce" style={{ minWidth: 0 }}>
                        <div className="marca-nome" title={brand.name}>
                            {brand.name}
                        </div>
                        <div className="marca-tipo">{brand.sub}</div>
                    </div>
                    <button className="recolher so-movel" onClick={() => setIsOpen(false)} aria-label={t('Fechar o menu')}>
                        <X size={16} />
                    </button>
                </div>
                <div className="menu-itens">
                    {groups.map((g) => (
                        <div key={g.title || 'home'}>
                            {g.title && <div className="menu-grupo">{g.title}</div>}
                            {g.items.map((m) => (
                                <NavLink
                                    key={m.route}
                                    to={m.route}
                                    end={m.route === root}
                                    className={m.highlight ? 'destaque-vender' : ''}
                                    title={collapsed ? m.name : undefined}
                                >
                                    <m.icon size={17} />
                                    <span className="cresce">{m.name}</span>
                                </NavLink>
                            ))}
                        </div>
                    ))}
                </div>
                <button
                    className="menu-encolher so-computador"
                    onClick={collapse}
                    title={collapsed ? t('Mostrar o menu') : t('Encolher o menu')}
                >
                    {collapsed ? (
                        <PanelLeftOpen size={16} />
                    ) : (
                        <>
                            <PanelLeftClose size={16} />
                            <span>{t('Encolher menu')}</span>
                        </>
                    )}
                </button>
            </nav>

            <div className="principal">
                <header className="topo">
                    <button className="topo-bt so-movel" onClick={() => setIsOpen(true)} aria-label={t('Abrir o menu')}>
                        <IconeMenu size={20} />
                    </button>
                    <div className="topo-titulo cresce">
                        {current?.group && <span className="topo-grupo">{current.group}</span>}
                        <b>{current?.name}</b>
                    </div>
                    {actionsTop}
                    <div className="conta" ref={refAccount}>
                        <button className="conta-bt" onClick={() => setAccountIsOpen(!accountIsOpen)} aria-expanded={accountIsOpen}>
                            <Avatar name={user.name} photo={user.photo} />
                            <span className="conta-nome so-computador">
                                <b>{user.name}</b>
                                <small>{user.detail}</small>
                            </span>
                            <ChevronDown size={15} className="so-computador" />
                        </button>
                        {accountIsOpen && (
                            <div className="conta-painel">
                                <div className="conta-cab">
                                    <b>{user.name}</b>
                                    <span className="fraco">{user.detail}</span>
                                </div>
                                {menuUser}
                                <button onClick={sign_out}>
                                    <LogOut size={15} />
                                    {t('Sair')}
                                </button>
                            </div>
                        )}
                    </div>
                </header>
                <main className="conteudo" ref={content}>
                    {children}
                </main>
            </div>
        </div>
    );
}
