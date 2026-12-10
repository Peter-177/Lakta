import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import CheckoutPage from '@/app/[locale]/booking/[bookingId]/checkout/page';
import UploadPage from '@/app/[locale]/booking/[bookingId]/upload/page';
import SubmittedPage from '@/app/[locale]/booking/[bookingId]/submitted/page';
import { CountdownTimer } from '@/components/ui/countdown-timer/CountdownTimer';
import { ProofUploader } from '@/components/ui/proof-uploader/ProofUploader';
import { getBooking, type BookingForCheckout } from '@/lib/booking/get-booking';

vi.mock('@/lib/booking/get-booking', () => ({ getBooking: vi.fn() }));
vi.mock('@/lib/booking/upload-proof', () => ({ uploadPaymentProof: vi.fn() }));
vi.mock('@/lib/auth/session', () => ({ currentUser: async () => ({ id: 'customer_1' }) }));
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
const params = () => Promise.resolve({ locale: 'en', bookingId: ID });

function seed(over: Partial<BookingForCheckout> = {}) {
  vi.mocked(getBooking).mockResolvedValue({
    ok: true,
    booking: {
      id: ID,
      studioId: 's',
      customerId: 'customer_1',
      status: 'awaiting_payment',
      slotStartUtc: '2030-12-07T06:00:00.000Z',
      slotEndUtc: '2030-12-07T09:00:00.000Z',
      sessions: [{ startUtc: '2030-12-07T06:00:00.000Z', endUtc: '2030-12-07T09:00:00.000Z' }],
      depositAmountEgp: 300,
      paidFromBalanceEgp: null,
      expiresAtUtc: new Date(Date.now() + 12 * 3_600_000).toISOString(),
      referenceCode: 'LK-ABC123',
      rejectionCount: 0,
      lastRejectionReason: null,
      freeCancellationDeadlineUtc: null,
      studioInstapayDestination: 'studio@instapay',
      studioInstapayAccountHolder: 'Studio Owner',
      studioInstapayMobile: '+201000000000',
      ...over,
    },
  });
}

const html = async (page: typeof CheckoutPage) => renderToStaticMarkup(await page({ params: params() }));

describe('checkout and upload pages', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('shows the amount, account and holder of an unpaid booking, and no booking code', async () => {
    seed();
    const page = await html(CheckoutPage);
    for (const text of ['300 EGP', 'studio@instapay', 'Studio Owner', '3 hours']) {
      expect(page).toContain(text);
    }
    expect(page).not.toContain('LK-ABC123');
    // The studio record's mobile number is not offered as a place to send money.
    expect(page).not.toContain('+201000000000');
  });

  it('never invents a payment account', async () => {
    seed({ studioInstapayDestination: null });
    const page = await html(CheckoutPage);
    expect(page).toContain('Payment details are not available');
    expect(page).not.toContain('InstaPay account');
    expect(page).not.toContain('@lakta');
  });

  it.each([
    ['confirmed', 'Your booking is confirmed'],
    ['cancelled_refundable', 'This booking is cancelled'],
    ['cancelled_forfeited', 'This booking is cancelled'],
  ] as const)('does not ask a %s booking to pay', async (status, title) => {
    seed({ status, expiresAtUtc: null });
    const page = await html(CheckoutPage);
    expect(page).toContain(title);
    expect(page).not.toContain('studio@instapay');
    expect(page).not.toContain('role="timer"');
  });

  it.each([
    ['checkout', CheckoutPage],
    ['upload', UploadPage],
  ])('sends a receipt under review from %s to the submitted page', async (_name, page) => {
    seed({ status: 'proof_uploaded', expiresAtUtc: null });
    await expect(html(page)).rejects.toThrow(`REDIRECT /en/booking/${ID}/submitted`);
  });

  it('shows the rejection reason on both pages', async () => {
    seed({ lastRejectionReason: 'Wrong amount' });
    expect(await html(CheckoutPage)).toContain('Wrong amount');
    expect(await html(UploadPage)).toContain('Wrong amount');
  });

  it("redirects someone else's booking", async () => {
    seed({ customerId: 'other' });
    await expect(html(UploadPage)).rejects.toThrow('REDIRECT /en');
  });

  it('shows the submitted page only while a receipt is under review', async () => {
    seed({ status: 'proof_uploaded', expiresAtUtc: null });
    const page = await html(SubmittedPage);
    expect(page).toContain('Payment proof submitted');
    expect(page).not.toContain('LK-ABC123');
    for (const status of ['awaiting_payment', 'confirmed'] as const) {
      seed({ status });
      await expect(html(SubmittedPage)).rejects.toThrow(`REDIRECT /en/booking/${ID}/checkout`);
    }
  });

  it('shows a 12-hour hold in hours', () => {
    render(
      <CountdownTimer
        expiresAtUtc={new Date(Date.now() + 12 * 3_600_000).toISOString()}
        locale="en"
        labels={{ expired: 'x', minutesLabel: 'm', secondsLabel: 's' }}
      />,
    );
    expect(screen.getByRole('timer').textContent).toMatch(/^(11:59:5\d|12:00:00)$/);
  });

  it('previews the chosen receipt, lets it be removed, and releases the preview', () => {
    const create = vi.fn(() => 'blob:preview');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const onFileSelected = vi.fn();
    const labels = { dragDropTitle: 'Drop', acceptedFormats: 'a', maxSize: 'm', invalidType: 'i', tooLarge: 't', empty: 'e' };
    const view = render(
      <ProofUploader
        onFileSelected={onFileSelected}
        onUpload={async () => {}}
        isUploading={false}
        uploadError={null}
        uploadSuccess={false}
        selectedFile={new File(['x'], 'receipt.png', { type: 'image/png' })}
        locale="en"
        labels={labels}
      />,
    );
    expect(screen.getByAltText('Preview of the chosen receipt').getAttribute('src')).toBe('blob:preview');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onFileSelected).toHaveBeenCalledWith(null);
    view.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:preview');
  });
});
