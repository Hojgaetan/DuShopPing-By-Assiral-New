import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const siteUrl = 'https://www.dushopping.store';
const pageSize = 1000;

async function readPaths(client: SupabaseClient, table: 'produits' | 'boutiques' | 'categories') {
  const paths: string[] = [];
  const prefix = { produits: 'product', boutiques: 'seller', categories: 'category' }[table];
  const columns = table === 'categories' ? 'id,nom' : table === 'produits'
    ? 'id,boutiques!inner(statut_moderation)' : 'id';

  for (let offset = 0; ; offset += pageSize) {
    let query = client.from(table).select(columns).order('id').range(offset, offset + pageSize - 1);
    if (table === 'produits') {
      query = query.eq('statut', 'Actif').eq('boutiques.statut_moderation', 'Approuvee');
    }
    if (table === 'boutiques') {
      query = query.eq('statut_moderation', 'Approuvee');
    }
    const { data, error } = await query.returns<{ id: string; nom?: string }[]>();
    if (error) throw new Error(`Lecture du sitemap impossible pour ${table}.`);
    for (const row of data || []) {
      // Categories use their names in the public router.
      const value = table === 'categories' ? row.nom! : row.id;
      paths.push(`/${prefix}/${encodeURIComponent(value)}`);
    }
    if (!data || data.length < pageSize) return paths;
  }
}

export default async function handler(_request: IncomingMessage, response: ServerResponse) {
  try {
    const url = process.env.VITE_SUPABASE_URL;
    const key = process.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Configuration Supabase du sitemap manquante.');
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
    });
    const groups = await Promise.all([
      readPaths(client, 'produits'),
      readPaths(client, 'boutiques'),
      readPaths(client, 'categories'),
    ]);
    const paths = [...new Set(['/', '/mentions-legales', '/politique-confidentialite', ...groups.flat()])];
    if (paths.length > 50000) throw new Error('Le sitemap doit être réparti en plusieurs fichiers.');
    const entries = paths.map(path => `  <url><loc>${siteUrl}${path}</loc></url>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
    response.statusCode = 200;
    response.setHeader('Content-Type', 'application/xml; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
    response.end(xml);
  } catch (error) {
    console.error('Sitemap:', error instanceof Error ? error.message : 'Erreur inconnue');
    response.statusCode = 503;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Retry-After', '300');
    response.end('Sitemap temporairement indisponible.');
  }
}
