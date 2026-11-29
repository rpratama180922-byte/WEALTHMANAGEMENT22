export interface WorkspaceUser {
  id: string;
  name: string;
  createdAt: string;
}

export const WORKSPACE_USERS_STORAGE_KEY = 'wt_workspace_users_v1';
export const ACTIVE_WORKSPACE_USER_STORAGE_KEY = 'wt_active_workspace_user_v1';
export const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{3,48}$/;

export function sanitizeWorkspaceUserId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned;
}

export function generateWorkspaceUserId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const stamp = Date.now().toString(36).slice(-4);
  return `usr-${rand}${stamp}`.slice(0, 48);
}

export function sanitizeWorkspaceUserName(raw: string, fallback = 'Investor Utama'): string {
  const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 60);
  return clean.length >= 2 ? clean : fallback;
}

export function createDefaultWorkspaceUser(): WorkspaceUser {
  return {
    id: generateWorkspaceUserId(),
    name: 'Investor Utama',
    createdAt: new Date().toISOString(),
  };
}

export function normalizeWorkspaceUsersList(
  rawUsers: unknown,
  rawActiveId: unknown
): { users: WorkspaceUser[]; activeUser: WorkspaceUser } {
  const validUsers: WorkspaceUser[] = [];
  const seen = new Set<string>();

  if (Array.isArray(rawUsers)) {
    for (const item of rawUsers) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' && WORKSPACE_ID_REGEX.test(obj.id) ? obj.id : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      validUsers.push({
        id,
        name: sanitizeWorkspaceUserName(typeof obj.name === 'string' ? obj.name : ''),
        createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : new Date().toISOString(),
      });
    }
  }

  if (validUsers.length === 0) {
    const def = createDefaultWorkspaceUser();
    return { users: [def], activeUser: def };
  }

  const activeId = typeof rawActiveId === 'string' ? rawActiveId : '';
  const activeUser = validUsers.find((u) => u.id === activeId) ?? validUsers[0];
  return { users: validUsers, activeUser };
}
