// Supabase Edge Function entry point. Deploy with:
//   npx supabase functions deploy photo-proxy --no-verify-jwt
// (--no-verify-jwt: the website calls it without a session; it only relays Fragrantica pictures.)
import { handle } from './handler.ts';

Deno.serve((req) => handle(req));
