import { formatCairoTime } from '@/lib/i18n/format-cairo-time';
import { describeSession, formatEgp } from '@/components/booking/session-list';
import type { NotificationPayload } from '@/types/notifications';

/** Customer and admin text is always rendered as plain text (006 FR-009). */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

type Locale = 'ar' | 'en';

/**
 * Emails use a `dir` attribute on <html>. This is the one documented exception to the
 * logical-CSS rule, because email clients do not support it reliably.
 */
function layout(locale: Locale, body: string): string {
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  return `<!doctype html><html dir="${dir}" lang="${locale}"><body style="font-family:Arial,sans-serif;line-height:1.6;color:#111827">
<h2 style="color:#6D28D9">Lakta Media Production</h2>
${body}
</body></html>`;
}

const paragraph = (text: string) => `<p>${text}</p>`;
/** References, links and numbers stay left-to-right inside Arabic text. */
const ltr = (text: string) => `<span dir="ltr">${escapeHtml(text)}</span>`;
const link = (href: string, text: string) =>
  `<p><a href="${escapeHtml(href)}">${escapeHtml(text)}</a></p>`;
const multiline = (text: string) => escapeHtml(text).replace(/\r?\n/g, '<br>');

export interface RenderedEmail {
  subject: string;
  html: string;
}

/**
 * Tells the studio about a new request to add money (009 FR-025). In English, like
 * the other admin email. The receipt stays in private storage: no file and no link to it.
 */
export function renderTopUpRequestedEmail(request: {
  customerName: string;
  customerEmail: string;
  declaredAmountEgp: number;
}): RenderedEmail {
  const amount = `${request.declaredAmountEgp} EGP`;
  return {
    subject: `[Lakta Media] New Top-Up Request - ${amount}`,
    html: layout(
      'en',
      [
        paragraph('A new top-up request is waiting for review.'),
        paragraph(`Customer: ${escapeHtml(request.customerName || 'No name')}`),
        paragraph(`Email: ${ltr(request.customerEmail || 'not provided')}`),
        paragraph(`Amount the customer says they sent: <strong>${amount}</strong>`),
        paragraph('Check that the money arrived before you add it to the balance.'),
        link(`${appUrl()}/en/admin/top-ups`, 'Review top-ups'),
      ].join('\n'),
    ),
  };
}

/** In the customer's language. The studio's transfer reference is never included. */
export function renderTopUpApprovedEmail(decision: {
  locale: Locale;
  addedEgp: number;
  declaredEgp: number;
  balanceEgp: number;
}): RenderedEmail {
  const { locale } = decision;
  const isAr = locale === 'ar';
  const money = (amount: number) => escapeHtml(formatEgp(amount, locale));
  return {
    subject: isAr ? 'اتضاف رصيد لحسابك — لقطة للإنتاج الإعلامي' : 'Money added to your balance — Lakta Media',
    html: layout(
      locale,
      [
        paragraph(isAr ? 'طلب شحن رصيدك اتقبل.' : 'Your top-up was approved.'),
        paragraph(`${isAr ? 'اتضاف' : 'Added'}: <strong>${money(decision.addedEgp)}</strong>`),
        paragraph(`${isAr ? 'رصيدك دلوقتي' : 'New balance'}: <strong>${money(decision.balanceEgp)}</strong>`),
        decision.addedEgp === decision.declaredEgp
          ? ''
          : paragraph(
              isAr
                ? `إنت كتبت ${money(decision.declaredEgp)}. الاستوديو بيضيف المبلغ اللي وصل فعلاً بس.`
                : `You wrote ${money(decision.declaredEgp)}. The studio adds only the amount that actually arrived.`,
            ),
        link(`${appUrl()}/${locale}/wallet`, isAr ? 'عرض رصيدي' : 'View my balance'),
      ].join('\n'),
    ),
  };
}

export function renderTopUpRejectedEmail(decision: { locale: Locale; reason: string }): RenderedEmail {
  const { locale } = decision;
  const isAr = locale === 'ar';
  return {
    subject: isAr ? 'طلب شحن الرصيد اترفض' : 'Your top-up was not accepted',
    html: layout(
      locale,
      [
        paragraph(
          isAr
            ? 'مقدرناش نقبل طلب شحن رصيدك، ورصيدك ماتغيرش.'
            : 'We could not accept your top-up, and your balance has not changed.',
        ),
        paragraph(`${isAr ? 'السبب' : 'Reason'}: <span dir="auto">${multiline(decision.reason)}</span>`),
        link(`${appUrl()}/${locale}/wallet`, isAr ? 'ابعت طلب جديد' : 'Send a new request'),
      ].join('\n'),
    ),
  };
}

const section = (locale: Locale, title: string, text: string | null | undefined) =>
  `<h3>${title}</h3>${paragraph(
    text
      ? multiline(text)
      : locale === 'ar'
        ? 'يرجى التواصل مع الاستوديو للحصول على التفاصيل.'
        : 'Please contact the studio for details.',
  )}`;

/** A booking paid from the balance: the full price was taken, and cancelling returns money to it. */
function balanceConfirmation(
  payload: NotificationPayload,
  paid: NonNullable<NotificationPayload['balancePayment']>,
  parts: {
    locale: Locale;
    referenceLine: string;
    sessionLine: string;
    bookingUrl: string;
    when: (utc: string) => string;
  },
): RenderedEmail {
  const { locale } = parts;
  const isAr = locale === 'ar';
  const money = (amount: number) => escapeHtml(formatEgp(amount, locale));
  // A late cancellation keeps the deposit part, 100 EGP per hour (009 FR-020).
  const kept = payload.depositAmountEgp ?? 0;
  const total = money(paid.totalPaidEgp);
  const back = money(paid.totalPaidEgp - kept);
  const deadline = payload.freeCancellationDeadlineUtc;
  const terms = deadline
    ? [
        isAr
          ? `لو لغيت لحد المهلة، الـ${total} كلها ترجع لرصيدك. بعد المهلة بيتخصم ${money(kept)} ويرجع ${back} لرصيدك.`
          : `If you cancel by the deadline, the full ${total} returns to your balance. After the deadline ${money(kept)} is kept and ${back} returns to your balance.`,
        `${isAr ? 'استرداد كامل لو لغيت قبل' : 'Full return if you cancel by'}: ${parts.when(deadline)}`,
      ]
    : [
        isAr
          ? `مفيش فترة إلغاء مجاني: لو لغيت بيتخصم ${money(kept)} ويرجع ${back} لرصيدك.`
          : `No free cancellation window: a cancellation keeps ${money(kept)} and returns ${back} to your balance.`,
      ];

  return {
    subject: isAr ? 'تم تأكيد حجزك — لقطة للإنتاج الإعلامي' : 'Booking Confirmed — Lakta Media',
    html: layout(
      locale,
      [
        paragraph(isAr ? 'تم تأكيد حجزك.' : 'Your booking is confirmed.'),
        parts.referenceLine,
        parts.sessionLine,
        paragraph(`${isAr ? 'اتدفع من رصيدك' : 'Paid from your balance'}: <strong>${total}</strong>`),
        paragraph(
          `${isAr ? 'رصيدك بعد الدفع' : 'Balance after this payment'}: <strong>${money(paid.balanceAfterEgp)}</strong>`,
        ),
        section(locale, isAr ? 'الموقع والاتجاهات' : 'Location and directions', payload.studioDirections),
        section(locale, isAr ? 'إرشادات التحضير' : 'Preparation guidelines', payload.preparationGuidelines),
        `<h3>${isAr ? 'سياسة الإلغاء' : 'Cancellation policy'}</h3>`,
        ...terms.map(paragraph),
        // Remove with Phase 7, when the site can cancel it (T069).
        paragraph(
          isAr
            ? 'لسه مينفعش تلغي حجز الرصيد من الموقع. تواصل مع الاستوديو.'
            : 'You cannot cancel a balance booking on the site yet. Contact the studio.',
        ),
        link(parts.bookingUrl, isAr ? 'عرض الحجز' : 'View booking'),
      ].join('\n'),
    ),
  };
}

/** A cancelled balance booking: what went back to the balance and what was kept. */
function balanceCancellation(
  amounts: NonNullable<NotificationPayload['balanceCancellation']>,
  parts: { locale: Locale; referenceLine: string; sessionLine: string },
): RenderedEmail {
  const { locale } = parts;
  const isAr = locale === 'ar';
  const kept = formatEgp(amounts.keptEgp, locale);
  const money = (amount: number) => escapeHtml(formatEgp(amount, locale));
  const subject =
    amounts.keptEgp === 0
      ? isAr
        ? 'تم إلغاء حجزك — المبلغ كله رجع لرصيدك'
        : 'Booking Cancelled — Full Amount Returned to Your Balance'
      : isAr
        ? `تم إلغاء حجزك — اتخصم ${kept}`
        : `Booking Cancelled — ${kept} Kept`;

  return {
    subject,
    html: layout(
      locale,
      [
        paragraph(isAr ? 'تم إلغاء حجزك.' : 'Your booking has been cancelled.'),
        paragraph(
          `${isAr ? 'رجع لرصيدك' : 'Returned to your balance'}: <strong>${money(amounts.returnedEgp)}</strong>`,
        ),
        paragraph(`${isAr ? 'اتخصم' : 'Kept'}: <strong>${money(amounts.keptEgp)}</strong>`),
        parts.referenceLine,
        parts.sessionLine,
      ].join('\n'),
    ),
  };
}

export function renderEmail(payload: NotificationPayload): RenderedEmail {
  // The studio admin email is always English.
  const locale: Locale =
    payload.type === 'admin_proof_uploaded' ? 'en' : payload.customerLocale;
  const isAr = locale === 'ar';
  const reference = payload.referenceCode ?? payload.bookingId;
  const when = (utc: string) => escapeHtml(formatCairoTime(utc, { locale, format: 'date-time' }));
  const deposit = payload.depositAmountEgp ?? 200;
  const money = isAr ? `${deposit.toLocaleString('ar-EG')} ج.م` : `${deposit} EGP`;

  const referenceLine = paragraph(
    `${isAr ? 'رمز الحجز' : 'Booking reference'}: <strong>${ltr(reference)}</strong>`,
  );
  const sessionLabel = isAr ? 'موعد الجلسة' : 'Session';
  const sessionLine = payload.sessions?.length
    ? payload.sessions
        .map((session) => {
          const text = describeSession(session, locale);
          return paragraph(`${sessionLabel}: ${escapeHtml(`${text.day} · ${text.time} (${text.length})`)}`);
        })
        .join('\n')
    : paragraph(`${sessionLabel}: ${when(payload.slotStartUtc)}`);
  const bookingUrl = `${appUrl()}/${locale}/booking/${payload.bookingId}/checkout`;

  switch (payload.type) {
    case 'admin_proof_uploaded':
      return {
        subject: `[Lakta Media] New Payment Proof Uploaded - Booking #${reference}`,
        html: layout(
          'en',
          [
            paragraph('A new payment proof is waiting for review.'),
            referenceLine,
            paragraph(`Customer: ${escapeHtml(payload.customerName)}`),
            paragraph(`Phone: ${ltr(payload.customerPhone ?? 'not provided')}`),
            sessionLine,
            paragraph(`Deposit: ${money}`),
            link(`${appUrl()}/en/admin/booking/${payload.bookingId}`, 'Review booking'),
          ].join('\n'),
        ),
      };

    case 'customer_confirmed': {
      if (payload.balancePayment) {
        return balanceConfirmation(payload, payload.balancePayment, {
          locale, referenceLine, sessionLine, bookingUrl, when,
        });
      }
      const deadline = payload.freeCancellationDeadlineUtc;
      const deadlineText = deadline
        ? `${isAr ? 'يمكنك الإلغاء مع استرداد العربون حتى' : 'Free cancellation until'}: ${when(deadline)}`
        : isAr
          ? 'لا توجد فترة إلغاء مجاني لهذا الحجز؛ العربون غير قابل للاسترداد.'
          : 'No free cancellation window: the deposit for this booking is non-refundable.';
      return {
        subject: isAr ? 'تم تأكيد حجزك — لقطة للإنتاج الإعلامي' : 'Booking Confirmed — Lakta Media',
        html: layout(
          locale,
          [
            paragraph(isAr ? 'تم تأكيد حجزك.' : 'Your booking is confirmed.'),
            referenceLine,
            sessionLine,
            paragraph(`${isAr ? 'العربون' : 'Deposit'}: ${money}`),
            section(locale, isAr ? 'الموقع والاتجاهات' : 'Location and directions', payload.studioDirections),
            section(locale, isAr ? 'إرشادات التحضير' : 'Preparation guidelines', payload.preparationGuidelines),
            `<h3>${isAr ? 'سياسة الإلغاء' : 'Cancellation policy'}</h3>`,
            paragraph(
              isAr
                ? 'يسترد العربون عند الإلغاء قبل الموعد النهائي، وهو الأقرب بين ٢٤ ساعة بعد التأكيد و٢٤ ساعة قبل الجلسة.'
                : 'The deposit is refunded if you cancel by the deadline: the earlier of 24 hours after confirmation and 24 hours before the session.',
            ),
            paragraph(deadlineText),
            link(bookingUrl, isAr ? 'عرض الحجز' : 'View booking'),
          ].join('\n'),
        ),
      };
    }

    case 'customer_rejected':
      return {
        subject: isAr
          ? 'تم رفض إثبات الدفع — يرجى إعادة الرفع'
          : 'Payment proof rejected — please re-upload',
        html: layout(
          locale,
          [
            paragraph(isAr ? 'تعذر قبول إثبات الدفع.' : 'We could not accept your payment proof.'),
            referenceLine,
            sessionLine,
            paragraph(
              `${isAr ? 'السبب' : 'Reason'}: <span dir="auto">${multiline(payload.rejectionReason ?? '')}</span>`,
            ),
            payload.reuploadDeadlineUtc
              ? paragraph(
                  `${isAr ? 'أعد الرفع قبل' : 'Upload a new proof before'}: ${when(payload.reuploadDeadlineUtc)}`,
                )
              : '',
            link(
              `${appUrl()}/${locale}/booking/${payload.bookingId}/upload`,
              isAr ? 'إعادة رفع الإثبات' : 'Re-upload proof',
            ),
          ].join('\n'),
        ),
      };

    case 'customer_cancelled_refundable':
    case 'customer_cancelled_forfeited': {
      if (payload.balanceCancellation) {
        return balanceCancellation(payload.balanceCancellation, { locale, referenceLine, sessionLine });
      }
      const refundable = payload.type === 'customer_cancelled_refundable';
      const outcome = refundable
        ? isAr
          ? `تم إلغاء حجزك. سيُرد مبلغ ${money} إلى حساب إنستاباي الخاص بك خلال ٢٤–٤٨ ساعة.`
          : `Your booking has been cancelled. ${money} will be refunded to your InstaPay account within 24–48 hours.`
        : isAr
          ? `تم إلغاء حجزك. العربون البالغ ${money} غير قابل للاسترداد وفقاً لسياستنا.`
          : `Your booking has been cancelled. The ${money} deposit is non-refundable under our policy.`;
      return {
        subject: refundable
          ? isAr
            ? 'تم إلغاء حجزك — سيتم استرداد المبلغ'
            : 'Booking Cancelled — Refund Pending'
          : isAr
            ? 'تم إلغاء حجزك — العربون غير قابل للاسترداد'
            : 'Booking Cancelled — Deposit Non-Refundable',
        html: layout(locale, [paragraph(outcome), referenceLine, sessionLine].join('\n')),
      };
    }
  }
}
