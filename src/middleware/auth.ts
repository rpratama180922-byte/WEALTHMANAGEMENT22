import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';
import { ensureUserWorkspaceSeeded } from '../services/marketData/syncService.ts';
import { WORKSPACE_ID_REGEX, sanitizeWorkspaceUserName } from '../lib/workspaceUsers.ts';

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: {
    id: string;
    uid: string;
    email: string;
    displayName: string | null;
    role: string;
  };
}

function extractWorkspaceHeader(req: Request): { workspaceId: string; displayName: string } | null {
  const rawId = req.headers['x-workspace-user'];
  const idStr = (Array.isArray(rawId) ? rawId[0] : rawId)?.trim() ?? '';
  if (!idStr || !WORKSPACE_ID_REGEX.test(idStr)) {
    return null;
  }

  const rawName = req.headers['x-workspace-name'];
  const nameStr = (Array.isArray(rawName) ? rawName[0] : rawName)?.trim() ?? '';
  let decodedName = nameStr;
  try {
    decodedName = decodeURIComponent(nameStr);
  } catch {
    // keep raw if malformed URI encoding
  }
  return {
    workspaceId: idStr,
    displayName: sanitizeWorkspaceUserName(decodedName, 'Investor Utama'),
  };
}

export async function provisionWorkspaceUser(workspaceId: string, displayName?: string) {
  const uid = `ws:${workspaceId}`;
  const email = `${workspaceId}@user.wealthterminal.local`;
  const cleanName = sanitizeWorkspaceUserName(displayName ?? '', 'Investor Utama');
  const dbUser = await getOrCreateUser(uid, email, cleanName);
  await ensureUserWorkspaceSeeded(dbUser.id);
  return dbUser;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Token autentikasi kosong.' });
    }

    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const email = decoded.email || '';

      const authorizedEmail = process.env.AUTHORIZED_USER_EMAIL?.trim().toLowerCase();
      if (authorizedEmail && email.toLowerCase() !== authorizedEmail) {
        return res.status(403).json({
          error: 'FORBIDDEN',
          message: 'Akses ditolak: terminal ini dibatasi untuk satu pengguna pribadi yang terotorisasi.',
        });
      }

      const dbUser = await getOrCreateUser(decoded.uid, email, decoded.name);
      await ensureUserWorkspaceSeeded(dbUser.id);

      req.firebaseUser = decoded;
      req.dbUser = dbUser;
      return next();
    } catch (error) {
      console.error('Error verifying Firebase ID token:', error);
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'Sesi autentikasi tidak valid atau telah kedaluwarsa.',
      });
    }
  }

  const wsHeader = extractWorkspaceHeader(req);
  if (wsHeader) {
    try {
      const dbUser = await provisionWorkspaceUser(wsHeader.workspaceId, wsHeader.displayName);
      req.dbUser = dbUser;
      return next();
    } catch (error) {
      console.error('Error provisioning workspace user:', error);
      return res.status(500).json({
        error: 'WORKSPACE_USER_ERROR',
        message: 'Gagal memuat workspace pengguna dari database.',
      });
    }
  }

  return res.status(401).json({
    error: 'UNAUTHORIZED',
    message: 'Identitas pengguna diperlukan untuk mengakses workspace.',
  });
};

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const email = decoded.email || '';
        const authorizedEmail = process.env.AUTHORIZED_USER_EMAIL?.trim().toLowerCase();
        if (!authorizedEmail || email.toLowerCase() === authorizedEmail) {
          const dbUser = await getOrCreateUser(decoded.uid, email, decoded.name);
          await ensureUserWorkspaceSeeded(dbUser.id);
          req.firebaseUser = decoded;
          req.dbUser = dbUser;
        }
      } catch {
        // Ignore optional auth errors
      }
      return next();
    }
  }

  const wsHeader = extractWorkspaceHeader(req);
  if (wsHeader) {
    try {
      const dbUser = await provisionWorkspaceUser(wsHeader.workspaceId, wsHeader.displayName);
      req.dbUser = dbUser;
    } catch {
      // Ignore optional workspace errors
    }
  }
  return next();
};

const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests = 120, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path.split('/')[2] || 'api'}`;
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count++;
    if (entry.count > maxRequests) {
      return res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Terlalu banyak permintaan dalam waktu singkat. Coba lagi beberapa saat.',
      });
    }
    return next();
  };
}
