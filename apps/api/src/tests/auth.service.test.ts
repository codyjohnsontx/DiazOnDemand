import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EntitlementTier, Role } from '@diaz/shared';
import { AuthService } from '../auth/auth.service.js';
import type { RequestWithUser } from '../common/request-with-user.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const LOCAL_DB = 'postgresql://postgres:postgres@localhost:5432/diaz_ondemand';
const REMOTE_DB = 'postgresql://app:secret@db.example.com:5432/diaz_ondemand';

const BYPASS_KEYS = [
  'NODE_ENV',
  'DEV_BYPASS_AUTH',
  'DATABASE_URL',
  'CLERK_SECRET_KEY',
  'CLERK_JWT_ISSUER',
  'CLERK_AUTHORIZED_PARTIES',
] as const;

// The seeded bypass user is an ADMIN with PREMIUM access, so every test here
// resolves to that record: a bypass that slipped through would hand it back.
function seededAdminUpsert() {
  return vi.fn().mockResolvedValue({
    id: 'user_1',
    clerkUserId: 'dev_clerk_user',
    role: 'ADMIN',
    entitlement: { tier: 'PREMIUM', validUntil: null },
  });
}

function createAuthService(upsert = seededAdminUpsert()) {
  const prisma = { client: { user: { upsert } } } as unknown as PrismaService;

  return { service: new AuthService(prisma), upsert };
}

function unauthenticatedRequest() {
  return { headers: {} } as unknown as RequestWithUser;
}

function setEnv(values: Partial<Record<(typeof BYPASS_KEYS)[number], string | undefined>>) {
  for (const key of BYPASS_KEYS) {
    const value = values[key];

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

const originalEnv = Object.fromEntries(BYPASS_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  setEnv(originalEnv);
  vi.unstubAllGlobals();
});

describe('AuthService dev bypass', () => {
  it('refuses an uncredentialed request against a non-local database, whatever NODE_ENV says', async () => {
    for (const NODE_ENV of [undefined, 'development', 'test', 'production']) {
      const { service, upsert } = createAuthService();
      setEnv({ NODE_ENV, DEV_BYPASS_AUTH: 'true', DATABASE_URL: REMOTE_DB });

      await expect(service.authenticateRequest(unauthenticatedRequest())).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(upsert).not.toHaveBeenCalled();
    }
  });

  it('does not resolve an optional user against a non-local database', async () => {
    const { service } = createAuthService();
    setEnv({ NODE_ENV: undefined, DEV_BYPASS_AUTH: 'true', DATABASE_URL: REMOTE_DB });

    await expect(service.getOptionalUser(unauthenticatedRequest())).resolves.toBeNull();
  });

  it('still authenticates local development against a local database', async () => {
    const { service, upsert } = createAuthService();
    setEnv({
      NODE_ENV: 'development',
      DEV_BYPASS_AUTH: 'true',
      DATABASE_URL: LOCAL_DB,
      CLERK_SECRET_KEY: undefined,
    });

    await expect(service.authenticateRequest(unauthenticatedRequest())).resolves.toEqual({
      id: 'user_1',
      clerkUserId: 'dev_clerk_user',
      role: Role.ADMIN,
      entitlementTier: EntitlementTier.PREMIUM,
    });
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});

// These run the real verifyToken from @clerk/backend, not a mock, so they pin
// what the installed Clerk actually does with azp and iss. Only the JWKS fetch
// is stubbed: tokens are signed with a key generated here and served back as
// Clerk's JWKS, which is the whole of what a real Clerk instance contributes.
describe('AuthService Clerk token checks', () => {
  const ISSUER = 'https://tenant.clerk.accounts.dev';
  const WEB_ORIGIN = 'https://app.example.com';
  const KID = 'ins_unit_test';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwks = {
    keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
  };

  function sign(claims: Record<string, unknown>) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT', kid: KID })}.${encode({
      sub: 'user_web',
      iss: ISSUER,
      iat: now - 5,
      nbf: now - 5,
      exp: now + 600,
      ...claims,
    })}`;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);

    return `${unsigned}.${signer.sign(privateKey).toString('base64url')}`;
  }

  function bearer(token: string) {
    return { headers: { authorization: `Bearer ${token}` } } as unknown as RequestWithUser;
  }

  function configure(overrides: Partial<Record<(typeof BYPASS_KEYS)[number], string>> = {}) {
    setEnv({
      // Clerk's runtime reads the global fetch live only under NODE_ENV=test,
      // which is what lets the JWKS stub below reach it.
      NODE_ENV: 'test',
      DEV_BYPASS_AUTH: 'false',
      DATABASE_URL: LOCAL_DB,
      // A fresh key per test, so Clerk's JWKS cache never carries between them.
      CLERK_SECRET_KEY: `sk_test_${randomUUID()}`,
      CLERK_JWT_ISSUER: ISSUER,
      CLERK_AUTHORIZED_PARTIES: `${WEB_ORIGIN}, http://localhost:3000`,
      ...overrides,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(jwks), { status: 200 })),
    );
  }

  function userUpsert(clerkUserId: string) {
    return vi.fn().mockResolvedValue({
      id: 'user_2',
      clerkUserId,
      role: 'STUDENT',
      entitlement: { tier: 'FREE', validUntil: null },
    });
  }

  const refused = { message: 'Invalid authentication token' };

  it('accepts a web token whose azp is a listed origin', async () => {
    configure();
    const { service, upsert } = createAuthService(userUpsert('user_web'));

    await expect(
      service.authenticateRequest(bearer(sign({ azp: WEB_ORIGIN }))),
    ).resolves.toMatchObject({ clerkUserId: 'user_web' });
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('refuses a token whose azp is not listed, with the same 401 as any bad token', async () => {
    configure();
    const { service, upsert } = createAuthService(userUpsert('user_web'));

    for (const azp of [
      'https://evil.example.com',
      'https://app.example.com/',
      'http://app.example.com',
    ]) {
      await expect(service.authenticateRequest(bearer(sign({ azp })))).rejects.toMatchObject(
        refused,
      );
    }
    expect(upsert).not.toHaveBeenCalled();
  });

  // The Expo app's tokens look like this: a native request to Clerk carries no
  // Origin header, so Clerk mints the token without azp. If a Clerk upgrade
  // starts rejecting these, every mobile user is signed out - this test is what
  // makes that upgrade fail here first.
  it('accepts a native token that carries no azp', async () => {
    configure();
    const { service } = createAuthService(userUpsert('user_native'));

    await expect(
      service.authenticateRequest(bearer(sign({ sub: 'user_native' }))),
    ).resolves.toMatchObject({ clerkUserId: 'user_native' });
  });

  it('accepts a token whose iss matches, ignoring a trailing slash on the setting', async () => {
    configure({ CLERK_JWT_ISSUER: `${ISSUER}/` });
    const { service } = createAuthService(userUpsert('user_web'));

    await expect(
      service.authenticateRequest(bearer(sign({ azp: WEB_ORIGIN }))),
    ).resolves.toMatchObject({ clerkUserId: 'user_web' });
  });

  it('refuses a token from another Clerk instance, or with no issuer, with the same 401', async () => {
    configure();
    const { service, upsert } = createAuthService(userUpsert('user_web'));

    for (const iss of [
      'https://other-tenant.clerk.accounts.dev',
      `${ISSUER}.evil.com`,
      undefined,
    ]) {
      await expect(
        service.authenticateRequest(bearer(sign({ azp: WEB_ORIGIN, iss }))),
      ).rejects.toMatchObject(refused);
    }
    expect(upsert).not.toHaveBeenCalled();
  });

  it('refuses every token when the issuer or the authorized parties are not configured', async () => {
    for (const overrides of [
      { CLERK_JWT_ISSUER: '' },
      { CLERK_AUTHORIZED_PARTIES: '' },
      { CLERK_AUTHORIZED_PARTIES: ' , ' },
    ]) {
      configure(overrides);
      const { service, upsert } = createAuthService(userUpsert('user_web'));

      await expect(
        service.authenticateRequest(bearer(sign({ azp: WEB_ORIGIN }))),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(upsert).not.toHaveBeenCalled();
    }
  });
});
