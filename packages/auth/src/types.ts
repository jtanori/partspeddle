export interface JwtPayload {
  sub: string;           // user ID
  email: string;
  role: 'BUYER' | 'SELLER' | 'ADMIN';
  country: 'US' | 'CA' | 'MX';
  iat?: number;
  exp?: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

export interface AuthenticatedRequest {
  user: JwtPayload;
}
