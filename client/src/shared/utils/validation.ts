// shared/utils/validacoes.ts — as mesmas regras do servidor, para avisar logo enquanto se preenche o formulário.
import { now, todayIso } from './formatting';
// (o servidor volta a validar tudo; isto é só para ajudar quem escreve)

export function normalizePhone(v: string): string | null {
    const t = v.trim();
    if (!t) return '';
    const international = t.startsWith('+') || t.startsWith('00');
    let d = t.replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('258') && d.length >= 11) d = d.slice(3);
    if (/^8[2-7]\d{7}$/.test(d)) return d;
    if (/^2\d{7,8}$/.test(d)) return d;
    if (international && /^\d{8,15}$/.test(d)) return d;
    return null;
}

export type Rule = (v: any, all: Record<string, any>) => string | undefined;

export const R = {
    required:
        (msg = 'Campo obrigatório.'): Rule =>
        (v) =>
            v === undefined || v === null || String(v).trim() === '' ? msg : undefined,
    namePerson: (): Rule => (v) => {
        const s = String(v || '').trim();
        if (!s) return 'O nome é obrigatório.';
        if (s.length < 3) return 'O nome deve ter pelo menos 3 letras.';
        if (!/^[\p{L}][\p{L}\p{M}' .-]*$/u.test(s)) return 'O nome só pode ter letras, espaços, apóstrofo e hífen.';
    },
    minimum:
        (n: number, msg: string): Rule =>
        (v) =>
            String(v || '').trim().length < n ? msg : undefined,
    phone:
        (required = false): Rule =>
        (v) => {
            const s = String(v || '').trim();
            if (!s) return required ? 'O telefone é obrigatório.' : undefined;
            if (normalizePhone(s) === null) return 'Telefone inválido. Ex.: 84 123 4567 ou +258 84 123 4567.';
        },
    email:
        (required = false): Rule =>
        (v) => {
            const s = String(v || '').trim();
            if (!s) return required ? 'O email é obrigatório.' : undefined;
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return 'Email inválido. Ex.: nome@dominio.co.mz';
        },
    /** Código de utilizador FAR-/FER-/COM-/RES-XXXX-XXXX (aceita minúsculas e sem hífens). */
    code: (): Rule => (v) => {
        const s = String(v || '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
        if (!s) return 'Escreva o seu utilizador.';
        if (!/^(FAR|FER|COM|RES)[A-Z0-9]{8}$/.test(s)) return 'Utilizador inválido. Ex.: FER-XOPR-ZFTW';
    },
    nuit: (): Rule => (v) => {
        const s = String(v || '').replace(/\s/g, '');
        if (s && !/^\d{9}$/.test(s)) return 'O NUIT tem 9 dígitos.';
    },
    document: (): Rule => (v) => {
        const s = String(v || '').replace(/[\s.-]/g, '');
        if (s && !/^[A-Za-z0-9]{6,15}$/.test(s)) return 'Documento inválido. BI: 12 números e 1 letra.';
    },
    password: (): Rule => (v) => {
        const s = String(v || '');
        if (s.length < 8) return 'Mínimo 8 caracteres.';
        if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return 'Use letras e números.';
    },
    equal:
        (field: string, msg: string): Rule =>
        (v, t) =>
            v !== t[field] ? msg : undefined,
    datePast: (): Rule => (v) => {
        if (!v) return;
        const d = new Date(v + 'T00:00:00');
        if (isNaN(d.getTime()) || d > now()) return 'A data não pode ser no futuro.';
        if (Number(todayIso().slice(0, 4)) - d.getFullYear() > 120) return 'Data inválida.';
    },
    positive:
        (msg = 'Deve ser maior que zero.'): Rule =>
        (v) =>
            !(Number(v) > 0) ? msg : undefined,
};

/** Aplica as regras e devolve { campo: mensagem } só com os campos com erro. */
export function validate(values: Record<string, any>, rules: Record<string, Rule[]>): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const [field, list] of Object.entries(rules)) {
        for (const r of list) {
            const m = r(values[field], values);
            if (m) {
                errors[field] = m;
                break;
            }
        }
    }
    return errors;
}
