export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
	const res = await fetch(`/api${path}`, {
		method,
		credentials: 'same-origin',
		headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
		body: body !== undefined ? JSON.stringify(body) : undefined
	});
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new ApiError(res.status, data?.error ?? `Erreur ${res.status}`);
	return data as T;
}

export const api = {
	get: <T>(path: string) => request<T>('GET', path),
	post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
	patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
	del: <T>(path: string) => request<T>('DELETE', path)
};

export type Role = 'resident' | 'owner' | 'council' | 'admin';

export interface User {
	id: string;
	email: string | null;
	phone: string | null;
	display_name: string;
	role: Role;
	building: string | null;
	apartment: string | null;
}

export interface Announcement {
	id: string;
	title: string;
	body: string;
	audience: 'all' | 'owners' | 'council';
	pinned: boolean;
	author_name: string;
	created_at: string;
}

export type TicketKind = 'incident' | 'syndic' | 'project' | 'task';
export type TicketStatus = 'open' | 'in_progress' | 'waiting_syndic' | 'done' | 'cancelled';

export interface Ticket {
	id: string;
	kind: TicketKind;
	title: string;
	body: string;
	status: TicketStatus;
	priority: 'low' | 'normal' | 'high' | 'urgent';
	audience: 'all' | 'owners' | 'council';
	location: string | null;
	created_by: string;
	created_by_name: string;
	assignee_id: string | null;
	assignee_name: string | null;
	due_date: string | null;
	source: string | null;
	comment_count: number;
	created_at: string;
	updated_at: string;
}

export interface Comment {
	id: string;
	author_name: string;
	body: string;
	created_at: string;
}

export interface Document {
	id: string;
	title: string;
	folder: string;
	visibility: 'owners' | 'council';
	source: 'upload' | 'syndic';
	size_bytes: number;
	content_type: string;
	created_at: string;
}

const RANK: Record<Role, number> = { resident: 0, owner: 1, council: 2, admin: 3 };
export const atLeast = (user: User | null, role: Role) => !!user && RANK[user.role] >= RANK[role];

export const KIND_LABEL: Record<TicketKind, string> = {
	incident: 'Signalement',
	syndic: 'Sujet syndic',
	project: 'Projet',
	task: 'Tâche'
};
export const STATUS_LABEL: Record<TicketStatus, string> = {
	open: 'Ouvert',
	in_progress: 'En cours',
	waiting_syndic: 'Attente syndic',
	done: 'Terminé',
	cancelled: 'Annulé'
};
export const ROLE_LABEL: Record<Role, string> = {
	resident: 'Résident',
	owner: 'Copropriétaire',
	council: 'Conseil syndical',
	admin: 'Admin'
};

export interface CoproConfig {
	name: string;
	address: string | null;
	buildings: string[];
}

export const fmtDate = (iso: string) =>
	new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
