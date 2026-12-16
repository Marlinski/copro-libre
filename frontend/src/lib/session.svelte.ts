import { api, ApiError, type CoproConfig, type PersonInfo, type User } from './api.ts';

export const session = $state<{ user: User | null; loaded: boolean; copro: CoproConfig }>({
	user: null,
	loaded: false,
	copro: { name: '', address: null, buildings: [], privacy_contact: null, hosting: null }
});

/** Bouilles des membres, indexées par nom affiché (les API renvoient des noms). */
export const people = $state<{ byName: Record<string, PersonInfo> }>({ byName: {} });

export async function loadPeople() {
	try {
		const list = await api.get<PersonInfo[]>('/people');
		people.byName = Object.fromEntries(list.map((p) => [p.display_name, p]));
	} catch {
		/* non bloquant */
	}
}

export async function loadSession() {
	try {
		if (!session.copro.name) session.copro = await api.get<CoproConfig>('/config');
		session.user = await api.get<User>('/me');
		loadPeople();
	} catch (e) {
		if (!(e instanceof ApiError && e.status === 401)) console.error(e);
		session.user = null;
	} finally {
		session.loaded = true;
	}
}

export async function logout() {
	await api.post('/auth/logout');
	session.user = null;
}

/** Thème : suit le système tant que l'utilisateur n'a pas choisi. */
export const theme = $state<{ dark: boolean }>({
	dark:
		typeof window !== 'undefined' &&
		(document.documentElement.dataset.theme === 'dark' ||
			(!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches))
});

export function toggleTheme() {
	theme.dark = !theme.dark;
	const t = theme.dark ? 'dark' : 'light';
	document.documentElement.dataset.theme = t;
	try {
		localStorage.setItem('theme', t);
	} catch {
		/* navigation privée */
	}
}
