import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// The page under this segment is a client component, which cannot export metadata.
export const metadata: Metadata = { title: 'Favorites' };

export default function FavoritesLayout({ children }: { children: ReactNode }) {
  return children;
}
