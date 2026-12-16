import { api, ApiError, type CoproConfig, type User } from './api.ts';

export const session = $state<{ user: User | null; loaded: boolean; copro: CoproConfig }>({
	user: null,
	loaded: false,
	copro: { name: '', address: null, buildings: [] }
});

export async function loadSession() {
	try {
		if (!session.copro.name) session.copro = await api.get<CoproConfig>('/config');
		session.user = await api.get<User>('/me');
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
