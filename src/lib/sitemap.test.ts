import { afterEach, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import handler from '../../api/sitemap';

function responseRecorder() {
  const headers: Record<string, string> = {};
  const result = { statusCode: 0, body: '', headers };
  const response = {
    set statusCode(value: number) { result.statusCode = value; },
    setHeader(name: string, value: string) { headers[name] = value; },
    end(body: string) { result.body = body; },
  } as ServerResponse;
  return { result, response };
}

function configure() {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://catalogue.example');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('returns public URLs, encodes category names and excludes account routes', async () => {
  configure();
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const table = url.pathname.split('/').pop();
    if (table === 'produits') {
      expect(url.searchParams.get('statut')).toBe('eq.Actif');
      expect(url.searchParams.get('boutiques.statut_moderation')).toBe('eq.Approuvee');
      return Response.json([{ id: 'product-1' }]);
    }
    if (table === 'boutiques') {
      expect(url.searchParams.get('statut_moderation')).toBe('eq.Approuvee');
      return Response.json([{ id: 'store-1' }]);
    }
    return Response.json([{ id: 'category-1', nom: 'Beauté & soins' }]);
  }));
  const { result, response } = responseRecorder();
  await handler({} as IncomingMessage, response);
  expect(result.statusCode).toBe(200);
  expect(result.headers['Content-Type']).toContain('application/xml');
  expect(result.body).toContain('https://www.dushopping.store/product/product-1');
  expect(result.body).toContain('https://www.dushopping.store/seller/store-1');
  expect(result.body).toContain('/category/Beaut%C3%A9%20%26%20soins');
  expect(result.body).not.toMatch(/\/dashboard|\/admin|\/login|\/register/);
});

it('reads the next page when the catalogue exceeds the API page size', async () => {
  configure();
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith('/produits')) return Response.json([]);
    const offset = Number(url.searchParams.get('offset') || 0);
    return Response.json(offset === 0
      ? Array.from({ length: 1000 }, (_, index) => ({ id: `product-${index}` }))
      : [{ id: 'last-product' }]);
  }));
  const { result, response } = responseRecorder();
  await handler({} as IncomingMessage, response);
  expect(result.statusCode).toBe(200);
  expect(result.body).toContain('/product/last-product');
  expect(result.body.match(/<url>/g)).toHaveLength(1004);
});

it('returns a retryable error instead of caching an incomplete sitemap', async () => {
  configure();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'Unavailable' }, { status: 403 })));
  const { result, response } = responseRecorder();
  await handler({} as IncomingMessage, response);
  expect(result.statusCode).toBe(503);
  expect(result.headers['Cache-Control']).toBe('no-store');
  expect(result.headers['Retry-After']).toBe('300');
  expect(result.body).not.toContain('<urlset');
});
