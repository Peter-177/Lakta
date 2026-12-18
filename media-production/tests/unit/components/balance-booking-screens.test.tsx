// AI-authored (Claude Code), feature 009.
/** T062, T063: every screen says how a booking was paid (US3). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CheckoutPage from '@/app/[locale]/booking/[bookingId]/checkout/page';
import UploadPage from '@/app/[locale]/booking/[bookingId]/upload/page';
import SubmittedPage from '@/app/[locale]/booking/[bookingId]/submitted/page';
import BookingsPage from '@/app/[locale]/bookings/page';
import AdminBookingPage from '@/app/[locale]/admin/booking/[bookingId]/page';
import DashboardPage from '@/app/[locale]/admin/dashboard/page';
import { BookingRow } from '@/components/admin/admin-ui';
import { getBooking, type BookingForCheckout } from '@/lib/booking/get-booking';
import { getCustomerBookings, type CustomerBooking } from '@/lib/booking/get-customer-bookings';
import { canCancel } from '@/lib/booking/group-bookings';
import { getAdminBookingDetail, type AdminBookingDetailData } from '@/lib/admin/get-admin-booking-detail';
import { getAdminBookings } from '@/lib/admin/get-admin-bookings';
import { getDashboardStats } from '@/lib/admin/get-dashboard-stats';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

vi.mock('@/lib/booking/get-booking', () => ({ getBooking: vi.fn() }));
vi.mock('@/lib/booking/get-customer-bookings', () => ({ getCustomerBookings: vi.fn() }));
vi.mock('@/lib/booking/upload-proof', () => ({ uploadPaymentProof: vi.fn() }));
vi.mock('@/lib/admin/get-admin-booking-detail', () => ({ getAdminBookingDetail: vi.fn() }));
vi.mock('@/lib/admin/get-admin-bookings', () => ({ getAdminBookings: vi.fn() }));
vi.mock('@/lib/admin/get-dashboard-stats', () => ({ getDashboardStats: vi.fn() }));
vi.mock('@/lib/admin/confirm-booking', () => ({ confirmBooking: vi.fn() }));
vi.mock('@/lib/admin/reject-booking', () => ({ rejectBooking: vi.fn() }));
// A customer on the customer pages, the admin on the admin pages (an admin is sent away from the first).
const who = vi.hoisted(() => ({ admin: false }));
vi.mock('@/lib/reels/read', () => ({ listMyReelOrders: async () => [] }));
vi.mock('@/lib/auth/session', () => ({
  currentUser: async () => ({ id: 'customer_1', publicMetadata: who.admin ? { role: 'admin' } : {} }),
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const ID = '00000000-0000-0000-0000-00000000000a';
const SESSIONS = [{ startUtc: '2030-12-07T06:00:00.000Z', endUtc: '2030-12-07T09:00:00.000Z' }];
type Locale = 'ar' | 'en';
type Page = (props: { params: Promise<{ locale: string; bookingId: string }> }) => Promise<React.ReactElement>;

const html = async (page: Page, locale: Locale = 'en') =>
  renderToStaticMarkup(await page({ params: Promise.resolve({ locale, bookingId: ID }) }));

function seedBooking(over: Partial<BookingForCheckout> = {}) {
  vi.mocked(getBooking).mockResolvedValue({
    ok: true,
    booking: {
      id: ID,
      studioId: 's',
      customerId: 'customer_1',
      status: 'confirmed',
      slotStartUtc: SESSIONS[0]!.startUtc,
      slotEndUtc: SESSIONS[0]!.endUtc,
      sessions: SESSIONS,
      depositAmountEgp: 300,
      paidFromBalanceEgp: 600,
      balanceCancellation: null,
      expiresAtUtc: null,
      rejectionCount: 0,
      lastRejectionReason: null,
      freeCancellationDeadlineUtc: '2030-12-06T06:00:00.000Z',
      studioInstapayDestination: 'studio@instapay',
      studioInstapayAccountHolder: 'Studio Owner',
      studioInstapayMobile: null,
      ...over,
    },
  });
}

const listed = (over: Partial<CustomerBooking> = {}): CustomerBooking => ({
  id: ID,
  status: 'confirmed',
  slotStartUtc: SESSIONS[0]!.startUtc,
  sessions: SESSIONS,
  depositAmountEgp: 300,
  paidFromBalanceEgp: 600,
  balanceCancellation: null,
  expiresAtUtc: null,
  lastRejectionReason: null,
  createdAt: SESSIONS[0]!.startUtc,
  ...over,
});

const myBookings = async (list: CustomerBooking[], locale: Locale = 'en') => {
  vi.mocked(getCustomerBookings).mockResolvedValue(list);
  return renderToStaticMarkup(await BookingsPage({ params: Promise.resolve({ locale }) }));
};

function seedAdminBooking(over: Partial<AdminBookingDetailData> = {}) {
  vi.mocked(getAdminBookingDetail).mockResolvedValue({
    ok: true,
    booking: {
      id: ID,
      status: 'confirmed',
      customerId: 'user_mona',
      customerName: 'Mona',
      customerEmail: 'mona@example.com',
      customerPhone: '01000000000',
      slotStartUtc: SESSIONS[0]!.startUtc,
      slotEndUtc: SESSIONS[0]!.endUtc,
      sessions: SESSIONS,
      depositAmountEgp: 300,
      paidFromBalanceEgp: 600,
      balanceCancellation: null,
      rejectionCount: 0,
      lastRejectionReason: null,
      confirmedAt: '2030-12-01T06:00:00.000Z',
      confirmedBy: null,
      currentProofId: null,
      currentProofSignedUrl: null,
      proofHistory: [],
      auditLog: [
        { id: '1', actorType: 'customer', actorId: 'customer_1', action: 'paid_from_balance', metadata: null, createdAt: '2030-12-01T06:00:00.000Z' },
      ],
      ...over,
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  who.admin = false;
});

describe('the customer’s booking pages', () => {
  it.each([
    ['en', 'Paid from your balance', '600 EGP', 'You paid 600 EGP from your balance'],
    ['ar', 'اتدفع من رصيدك', '٦٠٠ ج.م', 'اتدفع ٦٠٠ ج.م من رصيدك'],
  ] as const)('shows a balance booking as paid, with no deposit or receipt (%s)', async (locale, label, amount, thanks) => {
    seedBooking();
    const page = await html(CheckoutPage, locale);

    expect(page).toContain(label);
    expect(page).toContain(amount);
    expect(page).toContain(thanks);
    expect(page).not.toMatch(/Deposit|deposit|العربون|InstaPay|studio@instapay/);
  });

  it('keeps the deposit wording for a receipt booking', async () => {
    seedBooking({ paidFromBalanceEgp: null });
    const page = await html(CheckoutPage);
    expect(page).toContain('We received your deposit');
    expect(page).toContain('Deposit');
    expect(page).not.toContain('balance');
  });

  it('never asks a balance booking for a receipt', async () => {
    seedBooking();
    await expect(html(UploadPage)).rejects.toThrow('REDIRECT /en/bookings');
    await expect(html(SubmittedPage)).rejects.toThrow(`REDIRECT /en/booking/${ID}/checkout`);
  });

  it.each([
    ['en', 'Paid from your balance', '600 EGP'],
    ['ar', 'اتدفع من رصيدك', '٦٠٠ ج.م'],
  ] as const)('labels the amount in My Bookings (%s)', async (locale, label, amount) => {
    const page = await myBookings([listed()], locale);
    expect(page).toContain(label);
    expect(page).toContain(amount);
    expect(page).not.toMatch(/Deposit|العربون/);
  });

  it('offers the cancel link for either kind of booking', async () => {
    const before = Date.parse('2030-12-01T00:00:00.000Z');
    expect(canCancel(listed(), before)).toBe(true);
    expect(canCancel(listed({ paidFromBalanceEgp: null }), before)).toBe(true);
    expect(await myBookings([listed()])).toContain(`/booking/${ID}/cancel`);
    expect(await myBookings([listed({ paidFromBalanceEgp: null })])).toContain(`/booking/${ID}/cancel`);
  });
});

/** The receipt statuses say "refundable" or "non-refundable": false for money in the balance. */
describe('a cancelled balance booking', () => {
  const late = { returnedEgp: 300, keptEgp: 300 };
  const full = { returnedEgp: 600, keptEgp: 0 };

  it.each([
    ['cancelled_forfeited', late],
    ['cancelled_refundable', full],
  ] as const)('is only "cancelled" in My Bookings (%s)', async (status, amounts) => {
    const page = await myBookings([listed({ status, balanceCancellation: amounts })]);
    // next-intl is mocked to answer with the key.
    expect(page).toContain('status.cancelled-balance');
    expect(page).not.toMatch(/status\.cancelled-(forfeited|refundable)/);
  });

  it.each(['en', 'ar'] as const)('has that status in the message file (%s)', (locale) => {
    const messages = locale === 'ar' ? ar : en;
    expect(messages.booking.status['cancelled-balance']).toBe(locale === 'ar' ? 'ملغي' : 'Cancelled');
  });

  it('keeps the receipt statuses for a receipt booking', async () => {
    const page = await myBookings([listed({ status: 'cancelled_forfeited', paidFromBalanceEgp: null })]);
    expect(page).toContain('status.cancelled-forfeited');
    expect(page).not.toContain('status.cancelled-balance');
    expect(page).not.toContain('Returned to your balance');
  });

  it.each([
    ['en', 'Returned to your balance 300 EGP · Kept 300 EGP'],
    ['ar', 'رجع لرصيدك ٣٠٠ ج.م · اتخصم ٣٠٠ ج.م'],
  ] as const)('says what returned and what was kept (%s)', async (locale, text) => {
    expect(await myBookings([listed({ status: 'cancelled_forfeited', balanceCancellation: late })], locale)).toContain(text);

    seedBooking({ status: 'cancelled_forfeited', balanceCancellation: late });
    const page = await html(CheckoutPage, locale);
    expect(page).toContain(text);
    expect(page).not.toMatch(/Deposit|deposit|non-refundable|العربون|InstaPay|إنستاباي/);
  });

  it.each([
    ['en', 'Cancelled, paid from balance', 'Returned to the customer’s balance', 'Kept by the studio', '300 EGP', 'Do not send anything by InstaPay for this cancellation.'],
    ['ar', 'ملغى، حجز رصيد', 'رجع لرصيد العميل', 'اتخصم للاستوديو', '٣٠٠ ج.م', 'متحولش حاجة بإنستاباي للإلغاء ده.'],
  ] as const)('tells the admin there is nothing to transfer (%s)', async (locale, badge, returned, kept, amount, warning) => {
    who.admin = true;
    seedAdminBooking({ status: 'cancelled_forfeited', balanceCancellation: late });
    const page = await html(AdminBookingPage, locale);

    for (const text of [badge, returned, kept, amount, warning]) expect(page).toContain(text);
    expect(page).not.toMatch(/refundable|forfeited|مع استرداد|بدون استرداد/);
  });

  it.each([
    ['en', 'cancelled_refundable', 600, 'Cancelled, paid from balance'],
    ['ar', 'cancelled_forfeited', 600, 'ملغى، حجز رصيد'],
    ['en', 'cancelled_refundable', null, 'Cancelled, refundable'],
    ['ar', 'cancelled_forfeited', null, 'ملغى بدون استرداد'],
  ] as const)('is labelled the same way in admin lists (%s, %s, %s)', (locale, status, paid, label) => {
    const row = renderToStaticMarkup(
      <BookingRow
        locale={locale}
        href="/x"
        status={status}
        customerName="Mona"
        sessions={SESSIONS}
        depositAmountEgp={300}
        paidFromBalanceEgp={paid}
      />,
    );
    expect(row).toContain(label);
  });
});

describe('the admin pages', () => {
  beforeEach(() => {
    who.admin = true;
  });

  it.each([
    ['en', 'Paid from balance', '600 EGP', 'Paid from balance, booking confirmed', 'No receipt'],
    ['ar', 'مدفوع من الرصيد', '٦٠٠ ج.م', 'دفع من الرصيد وتأكيد الحجز', 'مفيش إيصال'],
  ] as const)('show a balance booking without receipt steps (%s)', async (locale, label, amount, history, noReceipt) => {
    seedAdminBooking();
    const page = await html(AdminBookingPage, locale);

    expect(page).toContain(label);
    expect(page).toContain(amount);
    expect(page).toContain(history);
    expect(page).toContain(noReceipt);
    expect(page).not.toContain('paid_from_balance');
    expect(page).not.toMatch(/Deposit due|العربون المطلوب|Payment receipt|إيصال الدفع|Waiting for the customer/);
  });

  it.each([
    ['en', 600, 'Customer’s balance'],
    ['ar', null, 'رصيد العميل'],
  ] as const)('link to the customer’s balance, however the booking was paid (%s)', async (locale, paid, label) => {
    seedAdminBooking({ paidFromBalanceEgp: paid });
    const page = await html(AdminBookingPage, locale);

    expect(page).toContain(`href="/${locale}/admin/wallets/user_mona"`);
    expect(page).toContain(label);
  });

  it('keep the deposit and the receipt section for a receipt booking', async () => {
    seedAdminBooking({ paidFromBalanceEgp: null, auditLog: [] });
    const page = await html(AdminBookingPage);
    expect(page).toContain('Deposit due');
    expect(page).toContain('Payment receipt');
    // The only mention is the link to the customer's balance.
    expect(page.replace('Customer’s balance', '')).not.toContain('balance<');
  });

  it.each([
    ['en', null, 'Deposit 300 EGP'],
    ['en', 600, 'Paid from balance 600 EGP'],
    ['ar', null, 'العربون ٣٠٠ ج.م'],
    ['ar', 600, 'من الرصيد ٦٠٠ ج.م'],
  ] as const)('label the amount in a list row (%s, %s)', (locale, paid, text) => {
    const row = renderToStaticMarkup(
      <BookingRow
        locale={locale}
        href="/x"
        status="confirmed"
        customerName="Mona"
        sessions={SESSIONS}
        depositAmountEgp={300}
        paidFromBalanceEgp={paid}
      />,
    );
    expect(row).toContain(text);
  });

  it.each([
    ['en', 'No saved time'],
    ['ar', 'لا يوجد موعد محفوظ'],
  ] as const)('show a booking whose sessions were lost instead of failing (%s)', (locale, text) => {
    const row = renderToStaticMarkup(
      <BookingRow
        locale={locale}
        href="/x"
        status="confirmed"
        customerName="Mona"
        sessions={[]}
        depositAmountEgp={300}
      />,
    );
    expect(row).toContain('Mona');
    expect(row).toContain(text);
  });

  it.each([
    ['en', 'InstaPay receipts that need your decision', 'receipt and balance bookings'],
    ['ar', 'إيصالات إنستاباي محتاجة قرارك', 'حجوزات الإيصال والرصيد'],
  ] as const)('say on the dashboard cards which bookings they count (%s)', async (locale, proofs, both) => {
    vi.mocked(getDashboardStats).mockResolvedValue({
      ok: true,
      stats: {
        awaiting_payment: 0, proof_uploaded: 1, confirmed: 2, expired: 0,
        cancelled_refundable: 0, cancelled_forfeited: 0, total: 3,
        confirmedThisWeek: 2, todaysSessions: 1,
      },
    });
    vi.mocked(getAdminBookings).mockResolvedValue({
      ok: true,
      total: 1,
      bookings: [
        {
          id: ID, status: 'confirmed', customerName: 'Mona',
          slotStartUtc: SESSIONS[0]!.startUtc, sessions: SESSIONS, operatingDayDate: '2030-12-07',
          depositAmountEgp: 300, paidFromBalanceEgp: 600, balanceCancellation: null, createdAt: SESSIONS[0]!.startUtc,
        },
      ],
    });
    const page = renderToStaticMarkup(
      await DashboardPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({}) }),
    );

    expect(page).toContain(proofs);
    expect(page.split(both)).toHaveLength(3); // today's and this week's cards
    expect(page).toContain(locale === 'ar' ? 'من الرصيد ٦٠٠ ج.م' : 'Paid from balance 600 EGP');
  });
});
