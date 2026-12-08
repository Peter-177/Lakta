// AI-authored (Claude Code), feature 010. With Google there is nothing to sign up to separately.
import { redirect } from 'next/navigation';

export default async function SignUpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/sign-in`);
}
