import { config } from '../config';

/**
 * OpenAPI 3.0 description of the Tamatsuki REST API, served by Swagger UI at /api/docs
 * (raw JSON at /api/docs.json). Keep it in step with the route files under src/modules.
 * Realtime gameplay runs over Socket.IO and is not described here.
 */

type Json = Record<string, unknown>;

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });
const obj = (properties: Json, required?: string[]): Json => ({
  type: 'object',
  properties,
  ...(required ? { required } : {}),
});
const arr = (items: Json): Json => ({ type: 'array', items });
const str = (extra: Json = {}): Json => ({ type: 'string', ...extra });
const int = (extra: Json = {}): Json => ({ type: 'integer', ...extra });
const num = (extra: Json = {}): Json => ({ type: 'number', ...extra });
const bool: Json = { type: 'boolean' };
const date: Json = { type: 'string', format: 'date-time' };
const id: Json = { type: 'string', example: '665f1c2e9b1d4a0012345678' };
const nullable = (schema: Json): Json => ({ ...schema, nullable: true });
const freeform: Json = { type: 'object', additionalProperties: true };

const json = (schema: Json, description = 'OK') => ({
  description,
  content: { 'application/json': { schema } },
});
const body = (schema: Json) => ({
  required: true,
  content: { 'application/json': { schema } },
});
const resp = (name: string) => ({ $ref: `#/components/responses/${name}` });

const pathParam = (name: string, description?: string) => ({
  name,
  in: 'path',
  required: true,
  schema: str(),
  description,
});
const query = (name: string, schema: Json, description?: string) => ({
  name,
  in: 'query',
  required: false,
  schema,
  description,
});
const csrfHeader = { $ref: '#/components/parameters/CsrfHeader' };

const bearer = [{ bearerAuth: [] }];
const optionalBearer = [{}, { bearerAuth: [] }];
const message = json(ref('Message'));

/** Responses every authenticated endpoint can return. */
const authErrors = { '401': resp('Unauthorized'), '403': resp('Forbidden') };
const adminErrors = { '400': resp('BadRequest'), ...authErrors };

const password = str({
  minLength: 8,
  maxLength: 128,
  description: 'At least 8 characters, with letters and numbers.',
});

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Tamatsuki API',
    version: '0.2.0',
    description: [
      'REST API for Tamatsuki.',
      '',
      '**Authentication.** `POST /auth/login` (or `/auth/register`) returns a short-lived `accessToken`; send it as `Authorization: Bearer <token>`. ',
      'The refresh token is set as the httpOnly cookie `tamatsuki_rt` (scoped to `/api/auth`). Cookie-authenticated endpoints ',
      '(`/auth/refresh`, `/auth/logout`) also need the header `X-Requested-With: tamatsuki`.',
      '',
      '**Errors** have the shape `{ "message": string, "code"?: string }`. Database errors (duplicate key `409`, invalid id or schema validation `400`) also include `statusCode`, `timestamp` and `path`.',
      '',
      '**Rate limits.** All `/api` routes share a limit of 300 requests a minute per client; stricter limits are noted per route. Going over returns `429`.',
      '',
      'Realtime gameplay (rooms, matchmaking, chat) runs over Socket.IO and is not covered here.',
    ].join('\n'),
  },
  servers: [{ url: `${config.publicApiUrl}/api` }],
  tags: [
    { name: 'System', description: 'Health and public configuration' },
    { name: 'Waitlist', description: 'Pre-launch waiting list' },
    { name: 'Auth', description: 'Accounts, sessions and passwords' },
    { name: 'Users', description: 'Player profiles' },
    { name: 'Matches', description: 'Match history' },
    { name: 'Leaderboards' },
    {
      name: 'Social',
      description: 'Friends, blocks, reports and notifications',
    },
    { name: 'Rooms' },
    { name: 'Admin', description: 'Admin-only endpoints (role `admin`)' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'tamatsuki_rt' },
    },
    parameters: {
      CsrfHeader: {
        name: 'X-Requested-With',
        in: 'header',
        required: true,
        schema: str({ enum: ['tamatsuki'] }),
        description: 'CSRF guard for cookie-authenticated endpoints.',
      },
    },
    responses: {
      BadRequest: json(
        ref('Error'),
        'Invalid request (code `VALIDATION` for body/query errors)',
      ),
      Unauthorized: json(ref('Error'), 'Missing or expired access token'),
      Forbidden: json(ref('Error'), 'Not allowed (or account suspended)'),
      NotFound: json(ref('Error'), 'Not found'),
      Conflict: json(ref('Error'), 'Conflict'),
      TooManyRequests: json(ref('Error'), 'Rate limit exceeded'),
    },
    schemas: {
      Error: obj(
        {
          message: str(),
          code: str(),
          statusCode: int({ description: 'Database errors only' }),
          timestamp: { ...date, description: 'Database errors only' },
          path: str({ description: 'Database errors only' }),
        },
        ['message'],
      ),
      Message: obj({ message: str() }, ['message']),
      User: obj(
        {
          id,
          username: str(),
          email: str({ format: 'email' }),
          avatar: nullable(str()),
          emailVerified: bool,
          role: str({ enum: ['user', 'admin'] }),
          createdAt: date,
        },
        ['id', 'username', 'email', 'role'],
      ),
      AuthResult: obj({ accessToken: str(), user: ref('User') }, [
        'accessToken',
        'user',
      ]),
      Session: obj({
        id,
        userAgent: str(),
        ip: str(),
        createdAt: date,
        lastUsedAt: date,
      }),
      Settings: obj({
        sound: bool,
        aimGuide: bool,
        allowInvites: str({ enum: ['everyone', 'friends', 'nobody'] }),
      }),
      Profile: obj({
        userId: id,
        username: str(),
        displayName: str(),
        avatar: nullable(str()),
        xp: int(),
        level: int(),
        levelFloorXp: int({
          description: 'XP at which the current level started',
        }),
        nextLevelXp: int({ description: 'XP needed for the next level' }),
        rating: int(),
        rank: str(),
        wins: int(),
        losses: int(),
        totalMatches: int(),
        winRate: num(),
        winStreak: int(),
        highestWinStreak: int(),
        preferredMode: str({ enum: ['online', 'computer', 'ai'] }),
        modeCounts: freeform,
        stats: freeform,
        daily: { ...freeform, description: 'Only present on your own profile' },
        createdAt: date,
      }),
      PlayerCard: obj({
        userId: id,
        username: str(),
        displayName: str(),
        avatar: nullable(str()),
        rating: int(),
        rank: str(),
        level: int(),
        online: bool,
      }),
      MatchPlayer: obj({
        seat: int(),
        kind: str({ description: 'human or bot' }),
        userId: nullable(id),
        username: str(),
        difficulty: nullable(str()),
        ratingBefore: nullable(int()),
        ratingAfter: nullable(int()),
        ratingChange: nullable(int()),
        xpEarned: nullable(int()),
        xpBreakdown: nullable(freeform),
        shots: int(),
        ballsPocketed: int(),
        fouls: int(),
      }),
      Match: obj({
        id,
        gameMode: str({ enum: ['online', 'computer', 'ai'] }),
        queue: nullable(str()),
        ranked: bool,
        difficulty: nullable(str()),
        status: str(),
        result: nullable(str()),
        winnerSeat: nullable(int()),
        counted: bool,
        shotCount: int(),
        startedAt: date,
        completedAt: nullable(date),
        players: arr(ref('MatchPlayer')),
        mySeat: nullable(
          int({ description: "The viewer's seat, if they played" }),
        ),
        won: nullable(bool),
      }),
      LeaderboardEntry: obj({
        position: int(),
        userId: id,
        username: str(),
        displayName: str(),
        avatar: nullable(str()),
        rank: str(),
        rating: int(),
        level: int(),
        wins: int(),
        losses: int(),
        totalMatches: int(),
        winRate: num(),
        highestWinStreak: int(),
        xp: int(),
        value: num({ description: 'The value of the chosen category' }),
      }),
      Season: obj({
        id,
        name: str(),
        number: int(),
        active: bool,
        startsAt: date,
        endsAt: nullable(date),
      }),
      Rank: obj(
        {
          name: str({ maxLength: 30 }),
          minRating: int({ minimum: 0, maximum: 5000 }),
        },
        ['name', 'minRating'],
      ),
      XpSettings: obj({
        completeMatch: int(),
        win: int(),
        upsetPer100: num(),
        upsetMax: int(),
        streakPerWin: int(),
        streakMax: int(),
        dailyFirstWin: int(),
        dailyThreeMatches: int(),
        minShotsForXp: int(),
        maxPairGamesPerDay: int(),
        levelBase: int(),
        botMultiplier: { type: 'object', additionalProperties: num() },
      }),
      EconomySettings: obj({ xp: ref('XpSettings'), ranks: arr(ref('Rank')) }),
      Notification: obj({
        id,
        type: str({
          enum: ['friend-request', 'friend-accepted', 'match-invite', 'system'],
        }),
        data: freeform,
        read: bool,
        createdAt: date,
      }),
      Friendship: obj({
        id,
        status: str({ enum: ['pending', 'accepted'] }),
        since: date,
        player: ref('PlayerCard'),
      }),
    },
  },
  paths: {
    // ── System ──
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Liveness check',
        responses: { '200': json(obj({ status: str({ example: 'ok' }) })) },
      },
    },
    '/ready': {
      get: {
        tags: ['System'],
        summary: 'Readiness check (MongoDB and Redis)',
        responses: {
          '200': json(
            obj({ mongo: bool, redis: bool }),
            'Both stores reachable',
          ),
          '503': json(
            obj({ mongo: bool, redis: bool }),
            'A store is unreachable',
          ),
        },
      },
    },
    '/config': {
      get: {
        tags: ['System'],
        summary: 'Public game configuration',
        responses: {
          '200': json(
            obj({
              ranks: arr(ref('Rank')),
              levelBase: int(),
              difficulties: obj({ computer: arr(str()), ai: arr(str()) }),
              shotClockSeconds: int(),
              reconnectGraceSeconds: int(),
            }),
          ),
        },
      },
    },

    // ── Waitlist ──
    '/waitlist': {
      post: {
        tags: ['Waitlist'],
        summary: 'Join the waiting list',
        description:
          'Idempotent: joining twice with the same email still returns 201. Limited to 10 requests per 15 minutes.',
        requestBody: body(
          obj(
            {
              email: str({ format: 'email', maxLength: 254 }),
              website: str({
                description:
                  'Honeypot field. Leave empty; bots that fill it are silently ignored.',
              }),
            },
            ['email'],
          ),
        ),
        responses: {
          '201': json(
            ref('Message'),
            'Added (message: "You\'re on the list!")',
          ),
          '400': json(ref('Message'), 'Invalid email'),
          '429': resp('TooManyRequests'),
        },
      },
    },

    // ── Auth ──
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Create an account',
        description:
          'Sets the refresh cookie. Limited to 20 requests per 15 minutes.',
        requestBody: body(
          obj(
            {
              username: str({
                minLength: 3,
                maxLength: 20,
                pattern: '^[a-zA-Z0-9_]+$',
              }),
              email: str({ format: 'email', maxLength: 254 }),
              password,
            },
            ['username', 'email', 'password'],
          ),
        ),
        responses: {
          '201': json(ref('AuthResult'), 'Created'),
          '400': resp('BadRequest'),
          '409': resp('Conflict'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Sign in with username or email',
        description:
          'Sets the refresh cookie. Limited to 20 requests per 15 minutes.',
        requestBody: body(
          obj(
            {
              login: str({ description: 'Username or email', maxLength: 254 }),
              password: str({ maxLength: 128 }),
            },
            ['login', 'password'],
          ),
        ),
        responses: {
          '200': json(ref('AuthResult')),
          '400': resp('BadRequest'),
          '401': resp('Unauthorized'),
          '403': resp('Forbidden'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Get a new access token',
        description:
          'Uses and rotates the refresh cookie. Limited to 30 requests a minute.',
        security: [{ refreshCookie: [] }],
        parameters: [csrfHeader],
        responses: {
          '200': json(ref('AuthResult')),
          '400': resp('BadRequest'),
          '401': resp('Unauthorized'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Sign out this device',
        security: [{ refreshCookie: [] }],
        parameters: [csrfHeader],
        responses: { '200': message, '400': resp('BadRequest') },
      },
    },
    '/auth/logout-all': {
      post: {
        tags: ['Auth'],
        summary: 'Sign out everywhere',
        security: bearer,
        responses: { '200': message, ...authErrors },
      },
    },
    '/auth/sessions': {
      get: {
        tags: ['Auth'],
        summary: 'List your active sessions',
        security: bearer,
        responses: {
          '200': json(obj({ sessions: arr(ref('Session')) })),
          ...authErrors,
        },
      },
    },
    '/auth/sessions/{id}': {
      delete: {
        tags: ['Auth'],
        summary: 'Revoke one of your sessions',
        security: bearer,
        parameters: [pathParam('id', 'Session id')],
        responses: { '200': message, '400': resp('BadRequest'), ...authErrors },
      },
    },
    '/auth/verify-email': {
      post: {
        tags: ['Auth'],
        summary: 'Confirm an email address',
        requestBody: body(
          obj({ token: str({ minLength: 10, maxLength: 200 }) }, ['token']),
        ),
        responses: {
          '200': json(obj({ user: ref('User') })),
          '400': resp('BadRequest'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/resend-verification': {
      post: {
        tags: ['Auth'],
        summary: 'Send a new verification email',
        security: bearer,
        responses: {
          '200': message,
          ...authErrors,
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Request a password reset email',
        description:
          'Always returns 200, whether or not the email has an account.',
        requestBody: body(obj({ email: str({ format: 'email' }) }, ['email'])),
        responses: {
          '200': message,
          '400': resp('BadRequest'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Set a new password with a reset token',
        requestBody: body(
          obj({ token: str({ minLength: 10, maxLength: 200 }), password }, [
            'token',
            'password',
          ]),
        ),
        responses: {
          '200': message,
          '400': resp('BadRequest'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/auth/change-password': {
      post: {
        tags: ['Auth'],
        summary: 'Change your password',
        description: 'Signs you out of all sessions.',
        security: bearer,
        requestBody: body(
          obj({ current: str({ maxLength: 128 }), password }, [
            'current',
            'password',
          ]),
        ),
        responses: {
          '200': message,
          '400': resp('BadRequest'),
          ...authErrors,
          '429': resp('TooManyRequests'),
        },
      },
    },

    // ── Users ──
    '/users/me': {
      get: {
        tags: ['Users'],
        summary: 'Your account, profile and settings',
        security: bearer,
        responses: {
          '200': json(
            obj({
              user: ref('User'),
              profile: ref('Profile'),
              settings: ref('Settings'),
            }),
          ),
          ...authErrors,
          '404': resp('NotFound'),
        },
      },
      patch: {
        tags: ['Users'],
        summary: 'Update your profile and settings',
        description: 'Limited to 20 requests a minute.',
        security: bearer,
        requestBody: body(
          obj({
            displayName: str({ minLength: 2, maxLength: 32 }),
            preferredMode: str({ enum: ['online', 'computer', 'ai'] }),
            settings: ref('Settings'),
          }),
        ),
        responses: {
          '200': json(obj({ profile: ref('Profile') })),
          '400': resp('BadRequest'),
          ...authErrors,
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/users/me/avatar': {
      post: {
        tags: ['Users'],
        summary: 'Upload an avatar',
        description:
          'PNG, JPEG or WebP, up to 1 MB. The file type is checked from its contents.',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: obj({ avatar: str({ format: 'binary' }) }, ['avatar']),
            },
          },
        },
        responses: {
          '200': json(
            obj({
              avatar: str({
                example:
                  '/uploads/avatars/665f1c2e9b1d4a0012345678-a1b2c3d4e5f6.png',
              }),
            }),
          ),
          '400': resp('BadRequest'),
          ...authErrors,
          '413': json(ref('Error'), 'File too large'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/users/search': {
      get: {
        tags: ['Users'],
        summary: 'Search players by username prefix',
        security: bearer,
        parameters: [
          {
            ...query('q', str({ minLength: 2, maxLength: 20 })),
            required: true,
          },
        ],
        responses: {
          '200': json(obj({ players: arr(ref('PlayerCard')) })),
          '400': resp('BadRequest'),
          ...authErrors,
        },
      },
    },
    '/users/{username}': {
      get: {
        tags: ['Users'],
        summary: "A player's public profile",
        security: optionalBearer,
        parameters: [pathParam('username')],
        responses: {
          '200': json(obj({ profile: ref('Profile'), online: bool })),
          '404': resp('NotFound'),
        },
      },
    },
    '/users/{username}/stats': {
      get: {
        tags: ['Users'],
        summary: "A player's detailed stats (last 50 matches)",
        security: optionalBearer,
        parameters: [pathParam('username')],
        responses: {
          '200': json(
            obj({
              profile: ref('Profile'),
              ratingHistory: arr(obj({ at: date, rating: int() })),
              recentForm: arr(str({ enum: ['W', 'L'] })),
              byMode: {
                type: 'object',
                additionalProperties: obj({ played: int(), won: int() }),
                description: 'Keyed by `online` or `<mode>:<difficulty>`',
              },
              averages: obj({
                ballsPerMatch: num(),
                foulRate: num(),
                potRate: num(),
              }),
              sampleSize: int(),
            }),
          ),
          '404': resp('NotFound'),
        },
      },
    },

    // ── Matches ──
    '/matches': {
      get: {
        tags: ['Matches'],
        summary: 'Match history (20 per page)',
        security: bearer,
        parameters: [
          query('page', int({ minimum: 1, maximum: 500, default: 1 })),
          query(
            'mode',
            str({ enum: ['all', 'online', 'computer', 'ai'], default: 'all' }),
          ),
          query('userId', str(), "Another player's id; defaults to you"),
        ],
        responses: {
          '200': json(
            obj({
              matches: arr(ref('Match')),
              total: int(),
              page: int(),
              pages: int(),
            }),
          ),
          '400': resp('BadRequest'),
          ...authErrors,
        },
      },
    },
    '/matches/{id}': {
      get: {
        tags: ['Matches'],
        summary: 'One match',
        security: bearer,
        parameters: [pathParam('id', 'Match id')],
        responses: {
          '200': json(obj({ match: ref('Match') })),
          ...authErrors,
          '404': resp('NotFound'),
        },
      },
    },

    // ── Leaderboards ──
    '/leaderboards': {
      get: {
        tags: ['Leaderboards'],
        summary: 'A leaderboard page (25 per page)',
        description:
          'Signed-in viewers also get their own standing in `me`. Win rate needs at least 10 matches to appear.',
        security: optionalBearer,
        parameters: [
          query(
            'category',
            str({
              enum: ['rating', 'wins', 'winRate', 'streak', 'matches', 'xp'],
              default: 'rating',
            }),
          ),
          query(
            'season',
            str({
              pattern: '^(all-time|current|[a-f0-9]{24})$',
              default: 'all-time',
            }),
            '`all-time`, `current` or a season id',
          ),
          query('page', int({ minimum: 1, maximum: 400, default: 1 })),
          query('search', str({ maxLength: 20 }), 'Username prefix'),
        ],
        responses: {
          '200': json(
            obj({
              category: str(),
              season: str(),
              page: int(),
              pages: int(),
              total: int(),
              entries: arr(ref('LeaderboardEntry')),
              me: nullable(obj({ position: int(), value: num() })),
            }),
          ),
          '400': resp('BadRequest'),
        },
      },
    },
    '/leaderboards/seasons': {
      get: {
        tags: ['Leaderboards'],
        summary: 'All seasons, newest first',
        responses: { '200': json(obj({ seasons: arr(ref('Season')) })) },
      },
    },

    // ── Social ──
    '/social/friends': {
      get: {
        tags: ['Social'],
        summary: 'Friends and pending requests',
        security: bearer,
        responses: {
          '200': json(
            obj({
              friends: arr(ref('Friendship')),
              incoming: arr(ref('Friendship')),
              outgoing: arr(ref('Friendship')),
            }),
          ),
          ...authErrors,
        },
      },
    },
    '/social/friends/requests': {
      post: {
        tags: ['Social'],
        summary: 'Send a friend request',
        description:
          'If that player had already asked you, this accepts their request instead. Limited to 20 requests a minute.',
        security: bearer,
        requestBody: body(
          obj({ username: str({ minLength: 3, maxLength: 20 }) }, ['username']),
        ),
        responses: {
          '200': json(
            obj({ status: str({ enum: ['accepted'] }) }),
            'Their pending request was accepted',
          ),
          '201': json(
            obj({ status: str({ enum: ['pending'] }) }),
            'Request sent',
          ),
          '400': resp('BadRequest'),
          ...authErrors,
          '404': resp('NotFound'),
          '409': resp('Conflict'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/social/friends/requests/{id}/{action}': {
      post: {
        tags: ['Social'],
        summary: 'Accept or reject a friend request sent to you',
        security: bearer,
        parameters: [
          pathParam('id', 'Friendship id'),
          {
            name: 'action',
            in: 'path',
            required: true,
            schema: str({ enum: ['accept', 'reject'] }),
          },
        ],
        responses: {
          '200': json(obj({ status: str({ enum: ['accepted', 'rejected'] }) })),
          '400': resp('BadRequest'),
          ...authErrors,
          '404': resp('NotFound'),
        },
      },
    },
    '/social/friends/{userId}': {
      delete: {
        tags: ['Social'],
        summary: 'Remove a friend (or cancel a request)',
        security: bearer,
        parameters: [pathParam('userId')],
        responses: {
          '200': json(obj({ removed: bool })),
          '400': resp('BadRequest'),
          ...authErrors,
        },
      },
    },
    '/social/blocks': {
      get: {
        tags: ['Social'],
        summary: 'Players you have blocked',
        security: bearer,
        responses: {
          '200': json(obj({ blocked: arr(ref('PlayerCard')) })),
          ...authErrors,
        },
      },
      post: {
        tags: ['Social'],
        summary: 'Block a player',
        description:
          'Also removes any friendship. Limited to 20 requests a minute.',
        security: bearer,
        requestBody: body(obj({ userId: id }, ['userId'])),
        responses: {
          '201': json(obj({ blocked: bool })),
          '400': resp('BadRequest'),
          ...authErrors,
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/social/blocks/{userId}': {
      delete: {
        tags: ['Social'],
        summary: 'Unblock a player',
        security: bearer,
        parameters: [pathParam('userId')],
        responses: {
          '200': json(obj({ blocked: bool })),
          '400': resp('BadRequest'),
          ...authErrors,
        },
      },
    },
    '/social/reports': {
      post: {
        tags: ['Social'],
        summary: 'Report a player',
        description: 'Limited to 10 reports an hour.',
        security: bearer,
        requestBody: body(
          obj(
            {
              userId: id,
              reason: str({
                enum: ['cheating', 'abuse', 'spam', 'name', 'other'],
              }),
              details: str({ maxLength: 1000 }),
              matchId: id,
            },
            ['userId', 'reason'],
          ),
        ),
        responses: {
          '201': message,
          '400': resp('BadRequest'),
          ...authErrors,
          '404': resp('NotFound'),
          '429': resp('TooManyRequests'),
        },
      },
    },
    '/social/notifications': {
      get: {
        tags: ['Social'],
        summary: 'Your latest 40 notifications',
        security: bearer,
        responses: {
          '200': json(
            obj({ notifications: arr(ref('Notification')), unread: int() }),
          ),
          ...authErrors,
        },
      },
    },
    '/social/notifications/read': {
      post: {
        tags: ['Social'],
        summary: 'Mark all notifications read',
        security: bearer,
        responses: { '200': json(obj({ ok: bool })), ...authErrors },
      },
    },

    // ── Rooms ──
    '/rooms/public': {
      get: {
        tags: ['Rooms'],
        summary: 'Open public rooms',
        description: 'Joining and playing happen over Socket.IO.',
        security: bearer,
        responses: {
          '200': json(obj({ rooms: arr(freeform) })),
          ...authErrors,
        },
      },
    },

    // ── Admin ──
    '/admin/stats': {
      get: {
        tags: ['Admin'],
        summary: 'Dashboard counters',
        security: bearer,
        responses: {
          '200': json(
            obj({
              users: int(),
              newUsers: int({ description: 'Last 24 hours' }),
              matches: int(),
              matchesToday: int(),
              openReports: int(),
              flags: int({ description: 'Unreviewed integrity flags' }),
              activeRooms: int(),
              online: int(),
              queue: freeform,
              byMode: arr(obj({ _id: str(), count: int() })),
            }),
          ),
          ...authErrors,
        },
      },
    },
    '/admin/users': {
      get: {
        tags: ['Admin'],
        summary: 'List users (25 per page)',
        security: bearer,
        parameters: [
          query('q', str({ maxLength: 254 }), 'Username or email prefix'),
          query('status', str({ enum: ['active', 'suspended'] })),
          query('page', int({ minimum: 1, default: 1 })),
        ],
        responses: {
          '200': json(
            obj({
              total: int(),
              pages: int(),
              users: arr(
                obj({
                  id,
                  username: str(),
                  email: str(),
                  status: str({ enum: ['active', 'suspended'] }),
                  role: str({ enum: ['user', 'admin'] }),
                  emailVerified: bool,
                  createdAt: date,
                  rating: int(),
                  totalMatches: int(),
                  xp: int(),
                }),
              ),
            }),
          ),
          ...adminErrors,
        },
      },
    },
    '/admin/users/{id}/status': {
      patch: {
        tags: ['Admin'],
        summary: 'Suspend or reinstate a user',
        description:
          'Suspending signs the user out everywhere, concedes any game in progress and removes them from matchmaking.',
        security: bearer,
        parameters: [pathParam('id', 'User id')],
        requestBody: body(
          obj(
            {
              status: str({ enum: ['active', 'suspended'] }),
              reason: str({ maxLength: 300 }),
            },
            ['status'],
          ),
        ),
        responses: {
          '200': json(obj({ id, status: str() })),
          ...adminErrors,
          '404': resp('NotFound'),
        },
      },
    },
    '/admin/matches': {
      get: {
        tags: ['Admin'],
        summary: 'List matches (25 per page)',
        security: bearer,
        parameters: [
          query('page', int({ minimum: 1, default: 1 })),
          query('status', str()),
          query('userId', str()),
        ],
        responses: {
          '200': json(
            obj({ total: int(), pages: int(), matches: arr(ref('Match')) }),
          ),
          ...adminErrors,
        },
      },
    },
    '/admin/reports': {
      get: {
        tags: ['Admin'],
        summary: 'Player reports (latest 100)',
        security: bearer,
        parameters: [
          query(
            'status',
            str({ enum: ['open', 'actioned', 'dismissed'], default: 'open' }),
          ),
        ],
        responses: {
          '200': json(
            obj({
              reports: arr(
                obj({
                  id,
                  reason: str(),
                  details: str(),
                  status: str(),
                  createdAt: date,
                  matchId: nullable(id),
                  reporter: obj({ id, username: str() }),
                  reported: obj({ id, username: str(), status: str() }),
                  resolution: nullable(str()),
                }),
              ),
            }),
          ),
          ...adminErrors,
        },
      },
    },
    '/admin/reports/{id}': {
      patch: {
        tags: ['Admin'],
        summary: 'Resolve a report',
        security: bearer,
        parameters: [pathParam('id', 'Report id')],
        requestBody: body(
          obj(
            {
              status: str({ enum: ['actioned', 'dismissed'] }),
              resolution: str({ maxLength: 500 }),
            },
            ['status'],
          ),
        ),
        responses: {
          '200': json(obj({ id, status: str() })),
          ...adminErrors,
          '404': resp('NotFound'),
        },
      },
    },
    '/admin/flags': {
      get: {
        tags: ['Admin'],
        summary: 'Unreviewed integrity flags (latest 100)',
        security: bearer,
        responses: {
          '200': json(
            obj({
              flags: arr(
                obj({
                  id,
                  type: str(),
                  roomId: str(),
                  details: freeform,
                  createdAt: date,
                  user: nullable(obj({ id, username: str() })),
                }),
              ),
            }),
          ),
          ...authErrors,
        },
      },
    },
    '/admin/flags/{id}/review': {
      post: {
        tags: ['Admin'],
        summary: 'Mark a flag reviewed',
        security: bearer,
        parameters: [pathParam('id', 'Flag id')],
        responses: { '200': json(obj({ reviewed: bool })), ...adminErrors },
      },
    },
    '/admin/rooms': {
      get: {
        tags: ['Admin'],
        summary: 'Active game rooms',
        security: bearer,
        responses: {
          '200': json(obj({ rooms: arr(freeform) })),
          ...authErrors,
        },
      },
    },
    '/admin/matchmaking': {
      get: {
        tags: ['Admin'],
        summary: 'Matchmaking pool stats',
        security: bearer,
        responses: { '200': json(obj({ pools: freeform })), ...authErrors },
      },
    },
    '/admin/settings': {
      get: {
        tags: ['Admin'],
        summary: 'Economy settings (XP and ranks)',
        security: bearer,
        responses: { '200': json(ref('EconomySettings')), ...authErrors },
      },
      put: {
        tags: ['Admin'],
        summary: 'Update economy settings',
        description:
          'XP fields are merged into the current values; `ranks` replaces the whole list (max 20).',
        security: bearer,
        requestBody: body(
          obj({ xp: ref('XpSettings'), ranks: arr(ref('Rank')) }),
        ),
        responses: { '200': json(ref('EconomySettings')), ...adminErrors },
      },
    },
    '/admin/seasons': {
      get: {
        tags: ['Admin'],
        summary: 'All seasons (raw documents)',
        security: bearer,
        responses: {
          '200': json(obj({ seasons: arr(freeform) })),
          ...authErrors,
        },
      },
      post: {
        tags: ['Admin'],
        summary: 'Start a new season',
        description:
          'Closes the active season; its stats are kept for history.',
        security: bearer,
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: obj({ name: str({ minLength: 2, maxLength: 60 }) }),
            },
          },
        },
        responses: { '201': json(obj({ season: freeform })), ...adminErrors },
      },
    },
    '/admin/sessions/{userId}': {
      get: {
        tags: ['Admin'],
        summary: "A user's active sessions",
        security: bearer,
        parameters: [pathParam('userId')],
        responses: {
          '200': json(
            obj({
              sessions: arr(
                obj({ id, ip: str(), userAgent: str(), lastUsedAt: date }),
              ),
            }),
          ),
          ...adminErrors,
        },
      },
    },
  },
};
