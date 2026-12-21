// shared/components/MyAccount.tsx — user menu: my photo and (administrator) the database backup.
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, DatabaseBackup, Trash2, UserCircle } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Modal } from './ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { Avatar, reducePhoto } from './Icons';
import { useLanguage } from '@/shared/i18n';


/** Extra links of the user menu (top bar). */
export function AccountLinks() {
    const { t } = useLanguage();
    const { admin } = useSession();
    const [open, setOpen] = useState(false);
    const notify = useNotice();
    /** Downloads a copy of the database (.sql file: import it in phpMyAdmin or with the mysql command). */
    const copy = () => {
        const a = document.createElement('a');
        a.href = '/api/backup';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        notify(t('A descarregar a cópia de segurança…'));
    };
    return (
        <>
            <button onClick={() => setOpen(true)}><UserCircle size={15} />{t('A minha foto')}</button>
            {admin && <button onClick={copy}><DatabaseBackup size={15} />{t('Cópia de segurança')}</button>}
            {/* outside the user menu (portal): does not inherit the menu styles or close with it */}
            {open && createPortal(<MyAccount close={() => setOpen(false)} />, document.body)}
        </>
    );
}

function MyAccount({ close }: { close: () => void }) {
    const { s, reload } = useSession();
    const { t } = useLanguage();
    const notify = useNotice();
    const showError = useError();
    const file = useRef<HTMLInputElement>(null);
    const [sending, setSending] = useState(false);
    const u = s.user;

    const sendPhoto = async (f: File | undefined) => {
        if (!f) return;
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { showError(new Error(t('Escolha uma foto JPEG, PNG ou WebP.'))); return; }
        setSending(true);
        try {
            await api.put('/account/photo', { data: await reducePhoto(f, 400) });
            await reload();
            notify(t('Foto guardada.'));
        } catch (e) { showError(e); } finally { setSending(false); }
    };
    const takePhoto = async () => {
        try { await api.put('/account/photo', { photo: '' }); await reload(); notify(t('Foto retirada.')); } catch (e) { showError(e); }
    };

    return (
        <Modal title={t('A minha conta')} size="estreito" close={close} footer={<button className="bt pri" onClick={close}>{t('Fechar')}</button>}>
            <div className="linha" style={{ gap: 14 }}>
                <Avatar name={u.name} photo={u.photo} size={72} zoom />
                <div className="pilha" style={{ gap: 6 }}>
                    <b>{u.name}</b>
                    <div className="linha" style={{ gap: 6 }}>
                        <button className="bt p" disabled={sending} onClick={() => file.current?.click()}><Camera size={14} />{sending ? t('A enviar…') : u.photo ? t('Mudar foto') : t('Pôr foto')}</button>
                        {u.photo && <button className="bt p fantasma" onClick={takePhoto}><Trash2 size={14} />{t('Tirar')}</button>}
                    </div>
                    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { sendPhoto(e.target.files?.[0]); e.target.value = ''; }} />
                </div>
            </div>
        </Modal>
    );
}
