// pages/restaurante/MenuDia.tsx — o menu do dia: pratos em destaque, com preço especial opcional.
// Aparece no topo do "Novo pedido" e na página online dos clientes. O gestor define; todos vêem.
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, Copy, Plus, Save, Star, Trash2 } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Entry, SearchBox, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { money, todayIso } from '@/shared/utils/formatting';
import type { Product } from '@/shared/utils/prices';
import { Icon } from '@/shared/components/Icons';

interface Item {
    product_id: number;
    name: string;
    icon: string;
    sale_price: number;
    special_price: string;
    highlight: boolean;
    available: boolean;
}

const yesterday = (d: string) => new Date(new Date(d + 'T12:00:00').getTime() - 864e5).toISOString().slice(0, 10);

export default function DailyMenu() {
    const { manager, company } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const [day, setDay] = useState(todayIso());
    const [items, setItems] = useState<Item[]>([]);
    const [changed, setChanged] = useState(false);
    const [q, setQ] = useState('');
    const { data: products } = useData<Product[]>(() => api.get('/products'), []);
    const { data: menu, reload } = useData<any[]>(() => api.get(`/restaurant/daily-menu?date=${day}`), [day]);

    useEffect(() => {
        if (!menu) return;
        setItems(
            menu.map((m) => ({
                product_id: m.product_id,
                name: m.name,
                icon: m.icon,
                sale_price: m.sale_price,
                available: m.available,
                special_price: m.special_price != null ? String(m.special_price).replace('.', ',') : '',
                highlight: m.highlight,
            })),
        );
        setChanged(false);
    }, [menu]);

    const outside = useMemo(
        () =>
            (products || []).filter(
                (p) => p.active && !items.some((i) => i.product_id === p.id) && (!q || p.name.toLowerCase().includes(q.toLowerCase())),
            ),
        [products, items, q],
    );

    const change = (fn: (l: Item[]) => Item[]) => {
        setItems(fn);
        setChanged(true);
    };
    const add = (p: Product) =>
        change((l) => [
            ...l,
            {
                product_id: p.id,
                name: p.name,
                icon: p.icon,
                sale_price: p.sale_price,
                special_price: '',
                highlight: false,
                available: p.available,
            },
        ]);
    const mover = (i: number, d: number) =>
        change((l) => {
            const n = [...l];
            const j = i + d;
            if (j < 0 || j >= n.length) return l;
            [n[i], n[j]] = [n[j], n[i]];
            return n;
        });

    const save = async () => {
        try {
            await api.put('/restaurant/daily-menu', {
                date: day,
                items: items.map((i) => ({
                    product_id: i.product_id,
                    highlight: i.highlight,
                    special_price: i.special_price.trim() ? Number(i.special_price.replace(',', '.')) : null,
                })),
            });
            alert_listeners('Menu do dia guardado. Já aparece na página online.');
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const copyYesterday = async () => {
        try {
            await api.post('/restaurant/daily-menu/copy', { from: yesterday(day), to: day });
            alert_listeners('Copiado o menu do dia anterior.');
            reload();
        } catch (e) {
            showError(e);
        }
    };

    return (
        <>
            <Header
                title="Menu do dia"
                sub={
                    manager
                        ? 'Escolha os pratos de hoje e, se quiser, um preço especial. Aparece no topo dos pedidos e na página online.'
                        : 'Os pratos de hoje.'
                }
            >
                <span className="linha" style={{ gap: 6 }}>
                    <CalendarDays size={16} />
                    <Entry type="date" value={day} onChange={(e) => setDay(e.target.value)} style={{ width: 165 }} />
                </span>
                {manager && (
                    <button className="bt" onClick={copyYesterday}>
                        <Copy size={15} />
                        Copiar do dia anterior
                    </button>
                )}
                {manager && (
                    <button className="bt pri" disabled={!changed} onClick={save}>
                        <Save size={15} />
                        Guardar menu
                    </button>
                )}
            </Header>
            {changed && <Alert type="aviso">Tem alterações por guardar.</Alert>}
            <div className="grade" style={{ gridTemplateColumns: manager ? 'minmax(0,1.3fr) minmax(0,1fr)' : '1fr', alignItems: 'start' }}>
                <div className="cartao pilha">
                    <h2>
                        <Star size={17} /> {company.name} ·{' '}
                        {new Date(day + 'T12:00:00').toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </h2>
                    {!items.length ? (
                        <Empty text={manager ? 'Junte pratos da lista ao lado.' : 'Ainda não há menu para este dia.'} />
                    ) : (
                        <ul className="lista-menu-dia">
                            {items.map((i, k) => (
                                <li key={i.product_id} className={i.highlight ? 'destaque' : ''}>
                                    <Icon className="emoji" value={i.icon} padrao="🍽️" />
                                    <div className="cresce">
                                        <b>{i.name}</b>
                                        {!i.available && (
                                            <span className="tag erro" style={{ marginLeft: 6 }}>
                                                Esgotado
                                            </span>
                                        )}
                                        <div className="fraco">Preço normal {money(i.sale_price)}</div>
                                    </div>
                                    {manager ? (
                                        <>
                                            <label
                                                className="linha"
                                                style={{ gap: 4 }}
                                                title="Prato em destaque (aparece primeiro, com estrela)"
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={i.highlight}
                                                    onChange={(e) =>
                                                        change((l) =>
                                                            l.map((x, j) => (j === k ? { ...x, highlight: e.target.checked } : x)),
                                                        )
                                                    }
                                                />
                                                ⭐
                                            </label>
                                            <Entry
                                                className="num"
                                                style={{ width: 110, textAlign: 'right' }}
                                                inputMode="decimal"
                                                placeholder="Preço especial"
                                                value={i.special_price}
                                                onChange={(e) =>
                                                    change((l) => l.map((x, j) => (j === k ? { ...x, special_price: e.target.value } : x)))
                                                }
                                            />
                                            <button className="bt p fantasma" onClick={() => mover(k, -1)} disabled={k === 0}>
                                                <ArrowUp size={14} />
                                            </button>
                                            <button className="bt p fantasma" onClick={() => mover(k, 1)} disabled={k === items.length - 1}>
                                                <ArrowDown size={14} />
                                            </button>
                                            <button className="bt p fantasma" onClick={() => change((l) => l.filter((_, j) => j !== k))}>
                                                <Trash2 size={14} />
                                            </button>
                                        </>
                                    ) : (
                                        <b className="num">
                                            {money(i.special_price ? Number(i.special_price.replace(',', '.')) : i.sale_price)}
                                        </b>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                {manager && (
                    <div className="cartao pilha">
                        <h2>Cardápio</h2>
                        <SearchBox value={q} change={setQ} placeholder="Procurar prato…" />
                        <ul className="lista-simples" style={{ maxHeight: 460, overflow: 'auto' }}>
                            {outside.map((p) => (
                                <li key={p.id}>
                                    <span className="linha" style={{ gap: 8 }}>
                                        <Icon className="icone-mini" value={p.icon} padrao="🍽️" /> {p.name}{' '}
                                        <span className="fraco">{money(p.sale_price)}</span>
                                    </span>
                                    <button className="bt p" onClick={() => add(p)}>
                                        <Plus size={14} />
                                        Juntar
                                    </button>
                                </li>
                            ))}
                            {!outside.length && <li className="fraco">Nada para juntar.</li>}
                        </ul>
                    </div>
                )}
            </div>
        </>
    );
}
