'use client';

import { useRouter } from 'next/navigation';
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';

interface CheckoutViewProps {
  locale: 'ar' | 'en';
  depositAmountDisplay: string;
  instapayAccount: string;
  instapayAccountHolder: string | null;
  uploadPath: string;
  labels: {
    instructionsHeading: string;
    depositAmountLabel: string;
    uploadCta: string;
  };
}

export function CheckoutView({
  locale,
  depositAmountDisplay,
  instapayAccount,
  instapayAccountHolder,
  uploadPath,
  labels,
}: CheckoutViewProps) {
  const router = useRouter();

  return (
    <InstaPayCard
      accountNumber={instapayAccount}
      accountHolder={instapayAccountHolder}
      depositAmount={depositAmountDisplay}
      locale={locale}
      labels={labels}
      onUploadClick={() => router.push(uploadPath)}
    />
  );
}
