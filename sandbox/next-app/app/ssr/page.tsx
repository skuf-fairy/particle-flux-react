import Page from '../page';

export const dynamic = 'force-dynamic';

export default function SSRPage() {
  return <><p data-testid="request-id">{crypto.randomUUID()}</p><Page /></>;
}
