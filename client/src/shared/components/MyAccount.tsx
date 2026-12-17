// shared/components/MinhaConta.tsx — menu do utilizador: a minha foto, o nome deste dispositivo e instalar a aplicação (PWA).
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Download, MonitorSmartphone, Trash2, UserCircle } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { setNameDevice, nameDevice, appInstalled } from '@/shared/utils/device';
import { install, useCanInstall } from '@/shared/services/pwa';
import { Alert, Field, Entry, Modal } from './ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { Avatar, shrinkPhoto } from './Icons';
import { useLanguage } from '@/shared/i18n';

/** Ligações extra do menu do utilizador (barra de topo). */
export function LinksAccount() {
    const { t } = useLanguage();
    const [is_open, setIsOpen] = useState(false);
    const can = useCanInstall();
    const alert_listeners = useWarning();
    return (
        <>
            <button onClick={() => setIsOpen(true)}>
                <UserCircle size={15} />
                {t('A minha foto e este dispositivo')}
            </button>
            {can && !appInstalled() && (
                <button
                    onClick={async () => {
                        if (await install())
                            alert_listeners(t('Aplicação instalada. Já a pode abrir pelo ícone no ambiente de trabalho / ecrã principal.'));
                    }}
                >
                    <Download size={15} />
                    {t('Instalar aplicação')}
                </button>
            )}
            {/* fora do menu do utilizador (portal): não herda os estilos do menu nem fecha com ele */}
            {is_open && createPortal(<MyAccount close={() => setIsOpen(false)} />, document.body)}
        </>
    );
}

function MyAccount({ close }: { close: () => void }) {
    const { s, reload } = useSession();
    const { t } = useLanguage();
    const alert_listeners = useWarning();
    const showError = useError();
    const file = useRef<HTMLInputElement>(null);
    const [aSend, setASend] = useState(false);
    const [name, setName] = useState(nameDevice());
    const can = useCanInstall();
    const u = s.user;

    const sendPhoto = async (f: File | undefined) => {
        if (!f) return;
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
            showError(new Error(t('Escolha uma foto JPEG, PNG ou WebP.')));
            return;
        }
        setASend(true);
        try {
            await api.put('/account/photo', { data: await shrinkPhoto(f, 400) });
            await reload();
            alert_listeners(t('Foto guardada.'));
        } catch (e) {
            showError(e);
        } finally {
            setASend(false);
        }
    };
    const removePhoto = async () => {
        try {
            await api.put('/account/photo', { photo: '' });
            await reload();
            alert_listeners(t('Foto retirada.'));
        } catch (e) {
            showError(e);
        }
    };
    const saveName = () => {
        setNameDevice(name);
        alert_listeners(t('Nome guardado. Aparece no registo de acessos a partir da próxima entrada.'));
    };

    return (
        <Modal
            title={t('A minha conta')}
            size="estreito"
            close={close}
            rodape={
                <button className="bt pri" onClick={close}>
                    {t('Fechar')}
                </button>
            }
        >
            <div className="pilha">
                <div className="linha" style={{ gap: 14 }}>
                    <Avatar name={u.name} photo={u.photo} size={72} zoom />
                    <div className="pilha" style={{ gap: 6 }}>
                        <b>{u.name}</b>
                        <div className="linha" style={{ gap: 6 }}>
                            <button className="bt p" disabled={aSend} onClick={() => file.current?.click()}>
                                <Camera size={14} />
                                {aSend ? t('A enviar…') : u.photo ? t('Mudar foto') : t('Pôr foto')}
                            </button>
                            {u.photo && (
                                <button className="bt p fantasma" onClick={removePhoto}>
                                    <Trash2 size={14} />
                                    {t('Tirar')}
                                </button>
                            )}
                        </div>
                        <input
                            ref={file}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            capture="user"
                            hidden
                            onChange={(e) => {
                                sendPhoto(e.target.files?.[0]);
                                e.target.value = '';
                            }}
                        />
                    </div>
                </div>
                <Field
                    label={t('Nome deste dispositivo')}
                    help={t('Ex.: Caixa 1, Computador do escritório, Telemóvel do gerente · aparece no registo de acessos')}
                >
                    <div className="linha" style={{ gap: 6 }}>
                        <Entry value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Caixa 1" />
                        <button className="bt" onClick={saveName}>
                            <MonitorSmartphone size={15} />
                            {t('Guardar')}
                        </button>
                    </div>
                </Field>
                {appInstalled() ? (
                    <Alert type="ok">{t('Está a usar a aplicação instalada.')}</Alert>
                ) : can ? (
                    <button className="bt" onClick={() => install()}>
                        <Download size={16} />
                        {t('Instalar a aplicação neste dispositivo')}
                    </button>
                ) : (
                    <p className="fraco" style={{ margin: 0 }}>
                        {t(
                            'Para instalar: no Chrome/Edge use o ícone de instalar na barra de endereço; no iPhone, Partilhar → «Adicionar ao ecrã principal».',
                        )}
                    </p>
                )}
            </div>
        </Modal>
    );
}
