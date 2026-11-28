import { prisma } from "./db";

/** Leave a popup message for an employee; it shows on their dashboard until they close it. */
export async function notify(userId: string, title: string, body: string) {
  await prisma.notification.create({ data: { userId, title, body } });
}
