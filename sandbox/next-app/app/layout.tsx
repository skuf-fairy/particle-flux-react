import type { ReactNode } from 'react';
import Link from 'next/link';
import './style.css';

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="ru"><body><main>
    <p className="eyebrow">PARTICLE-FLUX-REACT / NEXT.JS APP ROUTER</p>
    <nav><Link href="/">Server Component</Link><Link href="/ssr">Dynamic SSR</Link><Link href="/ref">Ref cases</Link><Link href="/other">Other page</Link></nav>
    {children}
  </main></body></html>;
}
