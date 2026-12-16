import type { TicketKind, TicketStatus, Ticket, Role } from './api.ts';

export type Tone = 'green' | 'sun' | 'brick' | 'sky' | 'plum' | 'muted';

export const KIND_TONE: Record<TicketKind, Tone> = {
	incident: 'brick',
	syndic: 'sky',
	project: 'green',
	task: 'plum'
};
export const KIND_ICON: Record<TicketKind, string> = {
	incident: 'wrench',
	syndic: 'building',
	project: 'sprout',
	task: 'list'
};
export const STATUS_TONE: Record<TicketStatus, Tone> = {
	open: 'sun',
	in_progress: 'sky',
	waiting_syndic: 'plum',
	done: 'green',
	cancelled: 'muted'
};
export const PRIORITY_LABEL: Record<Ticket['priority'], string> = {
	low: 'Pas pressé',
	normal: 'Normal',
	high: 'Important',
	urgent: 'Urgent'
};
export const ROLE_TONE: Record<Role, Tone> = {
	resident: 'sky',
	owner: 'green',
	council: 'plum',
	admin: 'brick'
};

export const isClosed = (s: TicketStatus) => s === 'done' || s === 'cancelled';

export function initials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const TONES: Tone[] = ['green', 'sun', 'brick', 'sky', 'plum'];
export function toneFor(name: string): Tone {
	let h = 0;
	for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
	return TONES[h % TONES.length];
}

const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
export function fromNow(iso: string): string {
	const diff = (new Date(iso).getTime() - Date.now()) / 1000;
	const abs = Math.abs(diff);
	if (abs < 60) return "à l'instant";
	if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
	if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
	if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), 'day');
	return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function greeting(): string {
	const h = new Date().getHours();
	if (h < 5) return 'Bonne nuit';
	if (h < 18) return 'Bonjour';
	return 'Bonsoir';
}

export const todayLabel = () =>
	new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
