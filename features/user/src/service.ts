// Ported from the legacy app (src/server/api/user/service.ts).
//
// Same recorded deviations as the other ported services: lazy getDb()
// instead of the import-time `db`, and NO drizzle prepared statements
// (the legacy module-level `.prepare()` cannot run against the lazy
// client; a plain findFirst is functionally identical — the
// global-property service set the precedent).
//
// Recorded deviation — `create`: the legacy service created the row
// through the NextAuth Drizzle adapter (`authDBAdapter.createUser`),
// which generated the id and accepted the NextAuth-shaped user object.
// The new app has no NextAuth (Better Auth creates user rows only via
// its own sign-in flows), so the service inserts the row directly:
// id via crypto.randomUUID() (the adapter used to generate it; the
// column is varchar(255)), and `emailVerified: true` is the boolean
// counterpart of the legacy `new Date()` (an admin-created user counts
// as verified, same intent — the Better Auth schema cannot hold a
// timestamp). Better Auth picks the row up on the user's first sign-in
// exactly like it picked up legacy adapter-created users, and the
// session role gate (auth stage) keeps "normal" users out until a
// manager promotes them through the ported user UI.
import { getDb, users } from "@bluevoid/db";
import { eq } from "drizzle-orm";
import type { MetadataType } from "@bluevoid/trpc";
import type { UpdatedUser, User } from "./validator";

async function getById(id: string): Promise<User> {
  const db = getDb();
  const user = await db.query.users.findFirst({
    where: eq(users.id, id),
  });
  if (!user)
    throw new Error(`[UserService]: Could not find user with id ${id}`);
  return user;
}

async function create(
  userData: Partial<User> & Pick<User, "email">,
): Promise<User> {
  const db = getDb();
  const [newUser] = await db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      emailVerified: true,
      ...userData,
    })
    .returning();
  if (!newUser)
    throw new Error(
      `[UserService]: Could not create user with email ${userData.email}`,
    );
  return newUser;
}

async function deleteById(id: string) {
  const db = getDb();
  return await db.delete(users).where(eq(users.id, id));
}

async function update(userData: UpdatedUser & MetadataType): Promise<User> {
  const db = getDb();
  const { id, ...dataToUpdate } = userData;
  const updatedUser = await db
    .update(users)
    .set(dataToUpdate)
    .where(eq(users.id, id))
    .returning();
  if (!updatedUser[0])
    throw new Error(`[UserService]: Could not update user with id ${id}`);
  return updatedUser[0];
}

const userService = { getById, create, deleteById, update };

export default userService;
