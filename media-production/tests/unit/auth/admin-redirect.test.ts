import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendAdminToAdminPages } from '@/lib/auth/admin-redirect';

const session = vi.hoisted(() => ({ user: null as null | { publicMetadata: { role?: 'admin' } } }));
vi.mock('@/lib/auth/session', () => ({ currentUser: async () => session.user }));

beforeEach(() => {
  session.user = null;
});

describe('sendAdminToAdminPages', () => {
  it('sends an admin to the admin pages, in their language', async () => {
    session.user = { publicMetadata: { role: 'admin' } };
    await expect(sendAdminToAdminPages('ar')).rejects.toMatchObject({ digest: expect.stringContaining('/ar/admin') });
  });

  it.each([
    ['a customer', { publicMetadata: {} }],
    ['a visitor', null],
  ])('leaves %s on the page', async (_who, user) => {
    session.user = user;
    await expect(sendAdminToAdminPages('en')).resolves.toBeUndefined();
  });
});
