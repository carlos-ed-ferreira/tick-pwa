import type { Metadata } from 'next';
import { ConsentSurface } from '@/features/connections/consent-surface';

export const metadata: Metadata = {
  referrer: 'no-referrer',
  robots: { follow: false, index: false },
};

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { authorization_id: authorizationId } = await searchParams;

  return (
    <ConsentSurface
      authorizationId={
        typeof authorizationId === 'string' ? authorizationId : null
      }
    />
  );
}
