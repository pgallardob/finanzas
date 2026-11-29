import type { RequestHandler } from 'express';
import { currentUser } from './context.js';
import { withCommunityScope } from '../config/communityScope.js';
import { availableCommunities, authorizedCommunity, isolationVersion } from '../services/communityAccessService.js';
import { HttpError } from '../http/errors.js';
import { db } from '../config/database.js';

async function validateLocalDocuments(value: unknown, community: string, origin: string) {
  const paths = new Set<string>();
  function visit(item: any) {
    if (!item || typeof item !== 'object') return;
    for (const [key, field] of Object.entries(item)) {
      if (['receipt_url','pdf_url','file_url','contract_url'].includes(key) && typeof field === 'string' && field) {
        let url: URL; try { url = new URL(field, origin); } catch { throw new HttpError(400, 'URL de documento no válida'); }
        const provenance = url.searchParams.get('community_id');
        if (url.searchParams.getAll('community_id').length > 1) throw new HttpError(400, 'Referencia de comunidad ambigua');
        if (provenance && provenance.toLowerCase() !== community) throw new HttpError(409, 'No se permite intercambiar documentos entre comunidades');
        // Express accepts case variants; host aliases must not bypass the local
        // file lookup or turn a different community's document into a URL field.
        if (url.pathname.toLowerCase().startsWith('/uploads/')) {
          const path = url.pathname.slice('/uploads/'.length);
          if (!/^[a-z][a-z0-9-]{0,30}\/[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(path)) throw new HttpError(400, 'Documento local no válido');
          paths.add(path);
        }
      }
      visit(field);
    }
  }
  visit(value);
  if (paths.size > 256) throw new HttpError(400, 'Demasiadas referencias de documentos');
  if (paths.size && (await db.query('SELECT path FROM files WHERE path=ANY($1::text[])', [[...paths]])).length !== paths.size) throw new HttpError(400, 'Un documento no pertenece a esta comunidad');
}

export function assertCommunityPayload(value: unknown, id: string): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { value.forEach(item => assertCommunityPayload(item, id)); return; }
  for (const [key, field] of Object.entries(value)) {
    if (['community_id','_community_id'].includes(key) && field != null && (typeof field !== 'string' || field.toLowerCase() !== id)) throw new HttpError(409, 'No se permite intercambiar datos o valores entre comunidades');
    assertCommunityPayload(field, id);
  }
}
function contextualData(value: any, id: string): any {
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(item => contextualData(item, id));
  const data = Object.fromEntries(Object.entries(value).map(([key, field]) => [key, contextualData(field, id)]));
  if ('id' in data || 'rut' in data || 'property_id' in data) {
    if (data.community_id != null && data.community_id !== id) throw new HttpError(503, 'Se rechazó una respuesta fuera de la comunidad autorizada');
    data.community_id = id;
  }
  return data;
}

export const requireCommunityScope: RequestHandler = async (req, res, next) => {
  const version = await isolationVersion();
  if (version < 6) { withCommunityScope({ mode: 'legacy' }, next); return; }
  const control = /^\/(users|communities)(\/|$)/.test(req.path);
  const user = currentUser();
  if (control && user.role !== 'super_admin') throw new HttpError(403, 'Solo el superadmin administra cuentas y asignaciones');
  const header = req.get('X-Community-ID'); const query = req.query.community_id;
  if (query !== undefined && typeof query !== 'string') throw new HttpError(400, 'Comunidad no válida');
  if (header && query && header.toLowerCase() !== query.toLowerCase()) throw new HttpError(400, 'La solicitud contiene comunidades contradictorias');
  const id = header || query;
  if (id) {
    const community = await authorizedCommunity(id);
    res.setHeader('X-Community-ID', community.id); res.vary('X-Community-ID'); res.vary('Cookie');
    if (!control) {
      if (!['GET','HEAD','OPTIONS'].includes(req.method)) assertCommunityPayload(req.body, community.id);
      const json = res.json.bind(res);
      res.json = body => json(body?.success ? { ...body, data: contextualData(body.data, community.id), community_id: community.id } : body);
    }
    await withCommunityScope({ mode: 'isolated', community }, async () => {
      if (!control && !['GET','HEAD','OPTIONS'].includes(req.method)) await validateLocalDocuments(req.body, community.id, `${req.protocol}://${req.get('host')}`);
      next();
    }); return;
  }
  if (user.role === 'super_admin' && control) { withCommunityScope({ mode: 'control' }, next); return; }
  const access = await availableCommunities(version);
  if (user.role === 'super_admin' && !access.communities.length && /^\/community\/?$/.test(req.path)) {
    withCommunityScope({ mode: 'bootstrap' }, next); return;
  }
  if (!access.communities.length) throw new HttpError(403, 'No tiene una comunidad asignada', 'COMMUNITY_ACCESS_DENIED');
  throw new HttpError(409, 'Seleccione una comunidad autorizada para esta solicitud', 'COMMUNITY_SELECTION_REQUIRED');
};
