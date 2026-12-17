// shared/utils/datas.ts — datas no fuso do PAÍS (FUSO_HORARIO, por omissão Africa/Maputo), nunca em UTC nem no fuso do servidor.
// Ex.: às 01:00 de 17/12 em Maputo ainda são 23:00 de 16/12 em UTC; "hoje" tem de ser 17/12.
import { env } from '../../config/env';

const formatDay = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** "AAAA-MM-DD" de um instante, no fuso do país. */
export const dayNoCountry = (d: Date = new Date()) => formatDay.format(d);

/** Hoje no país ("AAAA-MM-DD"). */
export const todayNoCountry = () => dayNoCountry();

/** Soma dias a uma data "AAAA-MM-DD" (sem horas: não há problemas de fuso nem de hora de Verão). */
export function addUpDays(day: string, n: number): string {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/** Hoje + n dias, no país. */
export const todayMore = (n: number) => addUpDays(todayNoCountry(), n);

/** Dias entre duas datas "AAAA-MM-DD" (b − a). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/** Primeiro dia do mês de uma data "AAAA-MM-DD". */
export const homeMonth = (day: string = todayNoCountry()) => `${day.slice(0, 8)}01`;
