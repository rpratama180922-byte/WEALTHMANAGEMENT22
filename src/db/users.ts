import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users, userSettings, userPreferences } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? undefined,
          updatedAt: new Date(),
        },
      })
      .returning();

    const user = result[0];

    await db
      .insert(userSettings)
      .values({ userId: user.id })
      .onConflictDoNothing();

    await db
      .insert(userPreferences)
      .values({ userId: user.id })
      .onConflictDoNothing();

    return user;
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Gagal menyinkronkan profil pengguna ke database.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserByUid:', error);
    throw new Error('Gagal membaca profil pengguna.', { cause: error });
  }
}
