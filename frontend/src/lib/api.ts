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
	del: <T>(path: string) => request<T>('DELETE', path),
	/** Envoi de fichiers (multipart) ; le navigateur pose lui-même le Content-Type. */
	upload: async <T>(path: string, files: File[]): Promise<T> => {
		const form = new FormData();
		for (const f of files) form.append('files', f, f.name);
		const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', body: form });
		const data = await res.json().catch(() => null);
		if (!res.ok) throw new ApiError(res.status, data?.error ?? (res.status === 413 ? 'Fichier trop lourd (25 Mo maximum)' : `Erreur ${res.status}`));
		return data as T;
	}
};

export interface Attachment {
	id: string;
	title: string;
	size_bytes: number;
	content_type: string;
	uploaded_by: string | null;
	uploaded_by_name: string | null;
	comment_id: string | null;
	created_at: string;
}

export type Role = 'resident' | 'owner' | 'council' | 'admin';

export interface User {
	id: string;
	email: string | null;
	phone: string | null;
	display_name: string;
	role: Role;
	building: string | null;
	apartment: string | null;
	avatar: string | null;
	avatar_color: string | null;
}

export interface PersonInfo {
	id: string;
	display_name: string;
	avatar: string | null;
	avatar_color: string | null;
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
	meeting_id: string | null;
	meeting_title: string | null;
	pin_x: number | null;
	pin_y: number | null;
	pin_z: number | null;
	comment_count: number;
	info_count: number;
	created_at: string;
	updated_at: string;
}

export type ActivityKind = 'comment' | 'info' | 'created' | 'status' | 'assigned' | 'unassigned' | 'priority' | 'attachment' | 'attachment_removed';
export interface Activity {
	id: string;
	kind: ActivityKind;
	author_name: string;
	body: string | null;
	created_at: string;
}
export interface TicketDetail {
	ticket: Ticket;
	infos: Activity[];
	activity: Activity[];
	can_edit: boolean;
	can_claim: boolean;
}

export interface Meeting {
	id: string;
	title: string;
	held_on: string;
	attendees: string;
	notes: string;
	audience: 'all' | 'owners' | 'council';
	created_by_name: string;
	ticket_count: number;
	open_count: number;
	unassigned_count: number;
	created_at: string;
}

export interface Document {
	id: string;
	title: string;
	folder: string;
	visibility: 'owners' | 'council';
	source: 'upload' | 'syndic' | 'ticket';
	size_bytes: number;
	content_type: string;
	created_at: string;
	ticket_id: string | null;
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
	privacy_contact: string | null;
	hosting: string | null;
}

export const fmtDate = (iso: string) =>
	new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
