import { Injectable, UnauthorizedException } from '@nestjs/common';
import { verifyToken } from '@clerk/backend';
import { Role } from '@diaz/shared';
import { EntitlementTier as DbEntitlementTier, Role as DbRole } from '@diaz/db';
import type { AuthUser, RequestWithUser } from '../common/request-with-user.js';
import { resolveEntitlementTier } from '../common/entitlement.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isDevAuthBypassEnabled, parseAuthorizedParties } from '../config/env.js';

/**
 * Whether a verified token's `iss` names the Clerk instance this API trusts.
 * `verifyToken` in @clerk/backend 2.x has no issuer option at all - it only
 * proves the token was signed by a key in the JWKS the secret key fetches - so
 * this is the check that refuses a token minted by another Clerk instance.
 * Exact match, ignoring only trailing slashes on either side.
 */
export function isExpectedIssuer(issuer: unknown, expected: string): boolean {
  const normalize = (value: string) => value.replace(/\/+$/, '');

  return typeof issuer === 'string' && normalize(issuer) === normalize(expected);
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async authenticateRequest(request: RequestWithUser): Promise<AuthUser> {
    const devBypass = isDevAuthBypassEnabled(process.env);

    const authorization = request.headers.authorization;
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;

    if (devBypass && !token) {
      const clerkUserId =
        request.headers['x-dev-user-id']?.toString() ??
        process.env.DEFAULT_DEV_CLERK_USER_ID ??
        'dev_clerk_user';
      return this.ensureUser(clerkUserId);
    }

    if (!token) {
      throw new UnauthorizedException('Missing Bearer token');
    }
    if (!process.env.CLERK_SECRET_KEY) {
      throw new UnauthorizedException('CLERK_SECRET_KEY is not configured');
    }

    // Startup validation requires both whenever the bypass is off. These
    // refusals are the request-time half: an empty list would make Clerk skip
    // the azp check entirely, so neither may silently fall back to "anything".
    const issuer = process.env.CLERK_JWT_ISSUER;
    if (!issuer) {
      throw new UnauthorizedException('CLERK_JWT_ISSUER is not configured');
    }
    const authorizedParties = parseAuthorizedParties(process.env.CLERK_AUTHORIZED_PARTIES);
    if (authorizedParties.length === 0) {
      throw new UnauthorizedException('CLERK_AUTHORIZED_PARTIES is not configured');
    }

    try {
      // authorizedParties checks the token's azp claim, the origin of the page
      // that minted it, so a token minted on any other site that shares this
      // Clerk instance is refused. A token with no azp is accepted: that is how
      // the Expo app's tokens arrive, because a native request to Clerk sends
      // no Origin header and Clerk leaves azp out when Origin is empty. In
      // @clerk/backend 2.x verifyToken skips the check when azp is absent.
      // Clerk 3.x rejects it instead, which would sign out every mobile user;
      // auth.service.test.ts pins the native case against the real verifyToken
      // so that upgrade fails CI rather than production.
      const payload = await verifyToken(token, {
        secretKey: process.env.CLERK_SECRET_KEY,
        authorizedParties,
      });

      if (!isExpectedIssuer(payload.iss, issuer)) {
        throw new UnauthorizedException('Token was issued by a different Clerk instance');
      }

      if (!payload.sub) {
        throw new UnauthorizedException('Missing user subject in token');
      }

      return this.ensureUser(payload.sub);
    } catch {
      throw new UnauthorizedException('Invalid authentication token');
    }
  }

  async getOptionalUser(request: RequestWithUser) {
    try {
      return await this.authenticateRequest(request);
    } catch {
      return null;
    }
  }

  private async ensureUser(clerkUserId: string) {
    const user = await this.prisma.client.user.upsert({
      where: { clerkUserId },
      update: {},
      create: {
        clerkUserId,
        role: DbRole.STUDENT,
        entitlement: {
          create: {
            tier: DbEntitlementTier.FREE,
          },
        },
      },
      include: {
        entitlement: true,
      },
    });
    const entitlementTier = resolveEntitlementTier(user.entitlement);
    const role =
      user.role === DbRole.ADMIN
        ? Role.ADMIN
        : user.role === DbRole.COACH
          ? Role.COACH
          : Role.STUDENT;

    return {
      id: user.id,
      clerkUserId: user.clerkUserId,
      role,
      entitlementTier,
    };
  }
}
