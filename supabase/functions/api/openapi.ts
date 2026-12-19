// GET /openapi.json — hand-written OpenAPI 3.1 spec.
// Public endpoint (no auth) so embedded Scalar UIs and AI tools can fetch it.
// Concept §0, §2, §8 — referenced from /docs and from the embed snippet.

import type { Context } from './_router.ts';

export const SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'Verse Companion Public API',
    version: '1.0.0',
    description:
      'Read-only access to Star Citizen Verse data — patch versions, news, ships, components. ' +
      'Bearer tokens (`scc_live_*`) are created in the admin UI at `/admin/api-tokens`. ' +
      'Rate-limited per token; see response headers `X-RateLimit-*`. ' +
      'Patch-version-aware: pass `?patch=` or omit for the current LIVE version.',
    contact: {
      name: 'Verse Companion',
      url: 'https://versecompanion-alpha.vercel.app',
    },
    license: { name: 'MIT' },
  },
  servers: [
    { url: 'https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/api', description: 'Production' },
  ],
  security: [{ BearerAuth: [] }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'scc_live_<32 chars>',
        description:
          'API token created in the admin UI. Send as `Authorization: Bearer scc_live_...`. ' +
          'Each token has scopes (see below) and an expiry (7/30/90/365 days, default 90, or none). ' +
          'Tokens are sha256-hashed at rest; the plaintext is shown ONCE at creation.',
      },
    },
    parameters: {
      PatchParam: {
        name: 'patch',
        in: 'query',
        description: 'Patch version (e.g. `4.8.0-LIVE.1825000`). Omit for the current LIVE version.',
        required: false,
        schema: { type: 'string' },
      },
      SourceParam: {
        name: 'source',
        in: 'query',
        description: 'Filter news by source channel.',
        required: false,
        schema: { type: 'string', enum: ['comm-link', 'spectrum', 'youtube', 'patch'] },
      },
    },
    headers: {
      XRateLimitLimit: {
        description: 'Maximum requests per minute for this token.',
        schema: { type: 'integer' },
      },
      XRateLimitRemaining: {
        description: 'Remaining requests in the current 60-second window.',
        schema: { type: 'integer' },
      },
      XRateLimitReset: {
        description: 'Unix epoch (seconds) at which the rate window resets.',
        schema: { type: 'integer' },
      },
      XCache: {
        description: 'Cache hit/miss indicator for cached endpoints.',
        schema: { type: 'string', enum: ['HIT', 'MISS'] },
      },
      XPatchVersion: {
        description: 'Patch version the response is anchored to (if applicable).',
        schema: { type: 'string' },
      },
      RetryAfter: {
        description: 'Seconds to wait before retrying after a 429.',
        schema: { type: 'integer' },
      },
    },
    schemas: {
      ErrorEnvelope: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', example: 'unauthorized' },
              message: { type: 'string', example: 'Invalid or revoked token.' },
            },
          },
        },
      },
      NewsItem: {
        type: 'object',
        required: ['source', 'title', 'url', 'published_at'],
        properties: {
          source: { type: 'string', enum: ['comm-link', 'spectrum', 'youtube', 'patch'] },
          title: { type: 'string' },
          url: { type: 'string', format: 'uri' },
          thumbnail: { type: ['string', 'null'], format: 'uri' },
          published_at: { type: 'string', format: 'date-time' },
        },
      },
      NewsResponse: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: { $ref: '#/components/schemas/NewsItem' } },
          meta: {
            type: 'object',
            properties: {
              count: { type: 'integer' },
              patch_version: { type: ['string', 'null'] },
              cached_at: { type: ['string', 'null'], format: 'date-time' },
            },
          },
        },
      },
      PatchResponse: {
        type: 'object',
        required: ['data'],
        properties: {
          data: {
            type: 'object',
            properties: {
              live: { type: ['string', 'null'], example: '4.8.0-LIVE.1825000' },
              ptu: { type: ['string', 'null'] },
              eptu: { type: ['string', 'null'] },
            },
          },
          meta: {
            type: 'object',
            properties: {
              detected_at: {
                type: 'object',
                properties: {
                  live: { type: ['string', 'null'], format: 'date-time' },
                  ptu: { type: ['string', 'null'], format: 'date-time' },
                  eptu: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
      },
      KeybindResponse: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                actionmap: { type: 'string' },
                action_name: { type: 'string' },
                label_key: { type: ['string', 'null'] },
                description_key: { type: ['string', 'null'] },
                category_label_key: { type: ['string', 'null'] },
                activation_mode: { type: ['string', 'null'] },
                bindings: {
                  type: 'object',
                  properties: {
                    keyboard: { type: ['string', 'null'] },
                    mouse: { type: ['string', 'null'] },
                    gamepad: { type: ['string', 'null'] },
                    joystick: { type: ['string', 'null'] },
                  },
                },
                categories: {
                  type: ['object', 'null'],
                  description: 'Curated hierarchy, or null while unclassified.',
                  properties: {
                    scope: { type: ['string', 'null'], enum: ['verse', 'in_game', 'out_of_game', null] },
                    environment: { type: ['string', 'null'] },
                    role: { type: ['string', 'null'] },
                    activity: { type: ['string', 'null'] },
                    action_group: { type: ['string', 'null'] },
                  },
                },
                sort: { type: 'integer' },
              },
            },
          },
          meta: {
            type: 'object',
            properties: {
              build_number: { type: ['string', 'null'] },
              patch_version: { type: ['string', 'null'] },
              channel: { type: ['string', 'null'] },
              count: { type: 'integer' },
              assigned_count: { type: 'integer' },
            },
          },
        },
      },
      EmptyListResponse: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: {} },
          meta: {
            type: 'object',
            properties: {
              patch_version: { type: ['string', 'null'] },
              message: { type: 'string' },
            },
          },
        },
      },
    },
  },
  paths: {
    '/v1/news': {
      get: {
        summary: 'List recent Verse news',
        description: 'Returns up to 50 items from the last 90 days, ordered by `published_at` DESC.',
        tags: ['Read'],
        security: [{ BearerAuth: ['news:read'] }],
        parameters: [{ $ref: '#/components/parameters/SourceParam' }],
        responses: {
          '200': {
            description: 'News list',
            headers: {
              'X-RateLimit-Limit': { $ref: '#/components/headers/XRateLimitLimit' },
              'X-RateLimit-Remaining': { $ref: '#/components/headers/XRateLimitRemaining' },
              'X-RateLimit-Reset': { $ref: '#/components/headers/XRateLimitReset' },
              'X-Cache': { $ref: '#/components/headers/XCache' },
              'X-Patch-Version': { $ref: '#/components/headers/XPatchVersion' },
            },
            content: { 'application/json': { schema: { $ref: '#/components/schemas/NewsResponse' } } },
          },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Forbidden (scope)'),
          '429': errorRef('Rate-limited'),
        },
      },
    },
    '/v1/whoami': {
      get: {
        summary: 'Introspect the calling token',
        description: 'Name, prefix, scopes and lifetime of the token in the Authorization header. ' +
          'Any valid token may call it — no scope required. Use it to check a grant or an approaching expiry.',
        tags: ['Read'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'The calling token (never the secret or its hash)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        prefix: { type: 'string' },
                        scopes: { type: 'array', items: { type: 'string' } },
                        created_at: { type: 'string', format: 'date-time' },
                        expires_at: { type: ['string', 'null'], format: 'date-time' },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': errorRef('Unauthorized or expired (token_expired)'),
          '429': errorRef('Rate-limited'),
        },
      },
    },
    '/v1/patch': {
      get: {
        summary: 'Current LIVE / PTU / EPTU patch versions',
        tags: ['Read'],
        security: [{ BearerAuth: ['patch:read'] }],
        responses: {
          '200': {
            description: 'Patch versions',
            headers: {
              'X-RateLimit-Limit': { $ref: '#/components/headers/XRateLimitLimit' },
              'X-RateLimit-Remaining': { $ref: '#/components/headers/XRateLimitRemaining' },
              'X-RateLimit-Reset': { $ref: '#/components/headers/XRateLimitReset' },
              'X-Cache': { $ref: '#/components/headers/XCache' },
              'X-Patch-Version': { $ref: '#/components/headers/XPatchVersion' },
            },
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PatchResponse' } } },
          },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Forbidden (scope)'),
          '429': errorRef('Rate-limited'),
        },
      },
    },
    '/v1/ships': {
      get: {
        summary: 'Ship roster (stub — data ingestion pending)',
        description: 'Returns an empty `data` array until the ship-data ingestion pipeline lands. ' +
          'See `meta.message` for status.',
        tags: ['Read'],
        security: [{ BearerAuth: ['ships:read'] }],
        parameters: [{ $ref: '#/components/parameters/PatchParam' }],
        responses: {
          '200': {
            description: 'Ship list (currently empty)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/EmptyListResponse' } } },
          },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Forbidden (scope)'),
          '429': errorRef('Rate-limited'),
        },
      },
    },
    '/v1/components': {
      get: {
        summary: 'Component catalog (stub — data ingestion pending)',
        description: 'Returns an empty `data` array until the component-data ingestion pipeline lands.',
        tags: ['Read'],
        security: [{ BearerAuth: ['components:read'] }],
        parameters: [{ $ref: '#/components/parameters/PatchParam' }],
        responses: {
          '200': {
            description: 'Component list (currently empty)',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/EmptyListResponse' } } },
          },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Forbidden (scope)'),
          '429': errorRef('Rate-limited'),
        },
      },
    },
    '/v1/keybinds': {
      get: {
        summary: 'Default input actions + curated category hierarchy',
        description:
          'Every default keybinding of the current LIVE build (extracted from ' +
          '`defaultProfile.xml`) plus the admin-curated Context hierarchy — L1 Scope, ' +
          'L2 Environment, L3 Role, L4 Activity, L5 Action Group. `categories` is ' +
          '`null` for an action nobody has classified yet.',
        tags: ['Read'],
        security: [{ BearerAuth: ['keybinds:read'] }],
        parameters: [
          {
            name: 'assigned_only',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: ['true'] },
            description: 'Return only actions that carry a curated category.',
          },
          {
            name: 'actionmap',
            in: 'query',
            required: false,
            schema: { type: 'string' },
            description: 'Restrict to one actionmap, e.g. `spaceship_movement`.',
          },
        ],
        responses: {
          '200': {
            description: 'Keybinding list for the current build',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/KeybindResponse' } } },
          },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Forbidden (scope)'),
          '429': errorRef('Rate-limited'),
        },
      },
    },
    '/v1/tokens': {
      get: {
        summary: 'List my API tokens (admin only)',
        description: 'Session-authed endpoint — uses the Supabase session JWT, not a Bearer API token. ' +
          'Caller must have `profiles.role = admin`.',
        tags: ['Admin'],
        responses: {
          '200': {
            description: 'Token list (metadata only — plaintext never returned)',
            content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array' } } } } },
          },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Not an admin'),
        },
      },
      post: {
        summary: 'Create a new API token (admin only)',
        description: 'Returns the plaintext token ONCE in the response body. Persisted as sha256 hash.',
        tags: ['Admin'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'scopes'],
                properties: {
                  name: { type: 'string', minLength: 1, maxLength: 80 },
                  scopes: {
                    type: 'array',
                    minItems: 1,
                    items: { type: 'string', enum: ['ships:read', 'components:read', 'keybinds:read', 'patch:read', 'news:read'] },
                  },
                  expires_in_days: {
                    type: ['integer', 'null'],
                    enum: [7, 30, 90, 365, null],
                    description: 'Token lifetime. Omit for the default of 90 days; `null` = no expiry.',
                  },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Token created — plaintext shown ONCE.',
            content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'object', properties: { plaintext: { type: 'string' }, token: { type: 'object' } } } } } } },
          },
          '400': errorRef('Invalid input'),
          '401': errorRef('Unauthorized'),
          '403': errorRef('Not an admin'),
          '409': errorRef('Token with this name already exists'),
        },
      },
    },
    '/v1/tokens/{id}': {
      delete: {
        summary: 'Revoke an API token (soft-delete)',
        tags: ['Admin'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Revoked', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } } },
          '401': errorRef('Unauthorized'),
          '403': errorRef('Not an admin'),
          '404': errorRef('Not found or already revoked'),
        },
      },
    },
    '/openapi.json': {
      get: {
        summary: 'OpenAPI 3.1 specification (public)',
        tags: ['Meta'],
        security: [],
        responses: {
          '200': { description: 'This document.', content: { 'application/json': {} } },
        },
      },
    },
    '/docs': {
      get: {
        summary: 'Interactive API reference (Scalar UI)',
        tags: ['Meta'],
        security: [],
        responses: {
          '200': { description: 'HTML page rendering Scalar against `/openapi.json`.', content: { 'text/html': {} } },
        },
      },
    },
  },
  tags: [
    { name: 'Read', description: 'Bearer-authenticated read endpoints (`*:read` scopes).' },
    { name: 'Admin', description: 'Session-authenticated token management. Admin role required.' },
    { name: 'Meta', description: 'Public meta endpoints — spec + docs.' },
  ],
  'x-scopes': {
    'ships:read': 'Game data — read /v1/ships*',
    'components:read': 'Game data — read /v1/components*',
    'keybinds:read': 'Game data — read /v1/keybinds',
    'patch:read': 'Verse & patches — read /v1/patch',
    'news:read': 'Verse & patches — read /v1/news',
    '*:read': 'Legacy wildcard: still honoured on old tokens, no longer issued',
  },
  'x-scope-categories': {
    game: ['ships:read', 'components:read', 'keybinds:read'],
    verse: ['patch:read', 'news:read'],
  },
};

function errorRef(description: string) {
  return {
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
  };
}

export function serve(ctx: Context): Response {
  ctx.responseHeaders.set('content-type', 'application/json; charset=utf-8');
  ctx.responseHeaders.set('Cache-Control', 'public, max-age=300, s-maxage=3600');
  return new Response(JSON.stringify(SPEC, null, 2), { status: 200, headers: ctx.responseHeaders });
}
