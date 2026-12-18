import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** Sets req.user when a valid token is sent; otherwise lets the request through as a guest. */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  override handleRequest<TUser>(err: unknown, user: TUser | false): TUser {
    if (err && !(err instanceof UnauthorizedException)) throw err;
    return (user || null) as TUser;
  }
}
