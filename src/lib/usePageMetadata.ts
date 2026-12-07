import { useEffect } from 'react';

interface PageMetadata {
  title: string;
  description: string;
  path?: string;
  noindex?: boolean;
}

export function usePageMetadata({ title, description, path, noindex = false }: PageMetadata) {
  useEffect(() => {
    const previousTitle = document.title;
    const descriptionTag = document.head.querySelector<HTMLMetaElement>('meta[name="description"]')!;
    const previousDescription = descriptionTag.content;
    document.title = title;
    const text = description.replace(/\s+/g, ' ').trim();
    descriptionTag.content = text.length > 160 ? text.slice(0, 157).trimEnd() + '…' : text;

    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    if (path) {
      canonical.href = new URL(path, 'https://www.dushopping.store').href;
      document.head.appendChild(canonical);
    }
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, follow';
    if (noindex) document.head.appendChild(robots);

    return () => {
      document.title = previousTitle;
      descriptionTag.content = previousDescription;
      canonical.remove();
      robots.remove();
    };
  }, [title, description, path, noindex]);
}
