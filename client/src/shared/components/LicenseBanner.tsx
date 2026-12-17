// shared/components/FaixaLicenca.tsx — faixa no topo com o estado da licença: período grátis, a terminar, em atraso.
import { Link } from 'react-router-dom';
import { Phone } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { useLanguage } from '@/shared/i18n';
import { date, sizeDisk, phonePretty } from '@/shared/utils/formatting';

export default function LicenseBanner() {
    const { s } = useSession();
    useLanguage(); // volta a desenhar-se ao mudar de idioma
    return (
        <>
            {s.armazenamento?.exceeded && <BannerDisk />}
            <Banner />
        </>
    );
}

/** Disco cheio: continua a vender, mas não cria novos registos nem carrega fotos. */
function BannerDisk() {
    const { s } = useSession();
    const { t } = useLanguage();
    const a = s.armazenamento;
    return (
        <div className="faixa-licenca em_atraso">
            <span className="cresce">
                <b>
                    {t('O espaço em disco da empresa está cheio ({usado} de {limite}).', {
                        usado: sizeDisk(a.used),
                        limite: sizeDisk(a.limit),
                    })}
                </b>{' '}
                {t('Pode continuar a vender, mas não pode carregar fotos nem criar novos produtos, clientes ou fornecedores.')}
            </span>
            <Link className="bt p pri" to="/support">
                {t('Mudar de plano')}
            </Link>
        </div>
    );
}

function Banner() {
    const { s } = useSession();
    const { t } = useLanguage();
    const { license: l, support } = s;
    if (l.status === 'ativa' || l.status === 'blocked') return null;
    const tel = phonePretty(support.mpesa || support.phone);
    const days = (n: number | null) => t(n === 1 ? '{n} dia' : '{n} dias', { n: n ?? 0 });
    const text =
        l.status === 'teste' ? (
            <>
                {t('Período grátis:')} <b>{t(l.days === 1 ? 'falta {n} dia' : 'faltam {n} dias', { n: l.days ?? 0 })}</b> (
                {t('até {data}', { data: date(l.license_until) })}). {t('Depois disso algumas funções ficam bloqueadas até ao pagamento.')}
            </>
        ) : l.status === 'a_end' ? (
            <>
                {t('A licença termina em')} <b>{days(l.days)}</b> ({date(l.license_until)}). {t('Renove para não ter funções bloqueadas.')}
            </>
        ) : (
            <>
                {t('A licença terminou em')} <b>{date(l.license_until)}</b>. {t('Relatórios, compras e alterações estão')}{' '}
                <b>{t('bloqueados')}</b>
                {t('; pode continuar a vender. O sistema bloqueia por completo em')} <b>{date(l.block_at)}</b>.
            </>
        );
    return (
        <div className={`faixa-licenca ${l.status}`}>
            <span className="cresce">
                {text} {t('Pagamento por M-Pesa:')} <b>{tel}</b>.
            </span>
            <a className="bt p" href={`tel:${support.phone}`}>
                <Phone size={14} />
                {phonePretty(support.phone)}
            </a>
            <Link className="bt p pri" to="/support">
                {l.status === 'teste' ? t('Ver planos') : t('Pagar agora')}
            </Link>
        </div>
    );
}
