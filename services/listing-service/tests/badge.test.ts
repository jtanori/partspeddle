import { describe, expect, it } from 'vitest';
import { badgeForSnapshot, earnsVerifiedBadge, withSellerBadge } from '../src/lib/badge';

/** Issue #11: attach 'Verified Yard' when seller scan count > 10. */
describe('verified yard badge', () => {
  it('acceptance: requires more than 10 border scans', () => {
    expect(earnsVerifiedBadge({ sellerId: 'y', borderScanCount: 11, trustScore: 700 })).toBe(true);
    expect(earnsVerifiedBadge({ sellerId: 'y', borderScanCount: 10, trustScore: 700 })).toBe(false);
    expect(earnsVerifiedBadge({ sellerId: 'y', borderScanCount: 9, trustScore: 700 })).toBe(false);
  });

  it('also requires a healthy trust score', () => {
    expect(earnsVerifiedBadge({ sellerId: 'y', borderScanCount: 20, trustScore: 599 })).toBe(false);
    expect(earnsVerifiedBadge({ sellerId: 'y', borderScanCount: 20, trustScore: 600 })).toBe(true);
  });

  it('assigns tiers consistently with the trust engine', () => {
    expect(badgeForSnapshot({ sellerId: 'y', borderScanCount: 50, trustScore: 850 })).toBe(
      'PLATINUM_YARD',
    );
    expect(badgeForSnapshot({ sellerId: 'y', borderScanCount: 11, trustScore: 610 })).toBe(
      'VERIFIED_YARD',
    );
    expect(badgeForSnapshot({ sellerId: 'y', borderScanCount: 0, trustScore: 500 })).toBe(
      'NEW_YARD',
    );
    expect(badgeForSnapshot({ sellerId: 'y', borderScanCount: 0, trustScore: 300 })).toBe(
      'AT_RISK',
    );
  });
});

describe('listing decoration', () => {
  const listing = { id: 'l1', title: 'Front Bumper Cover', price: 250 };

  it('attaches the badge without mutating the listing', () => {
    const decorated = withSellerBadge(listing, {
      sellerId: 'y',
      borderScanCount: 12,
      trustScore: 650,
    });
    expect(decorated.sellerBadge).toBe('VERIFIED_YARD');
    expect(decorated.sellerVerified).toBe(true);
    expect(listing).toEqual({ id: 'l1', title: 'Front Bumper Cover', price: 250 });
  });

  it('handles a missing trust snapshot gracefully', () => {
    const decorated = withSellerBadge(listing, null);
    expect(decorated.sellerBadge).toBeNull();
    expect(decorated.sellerVerified).toBe(false);
    expect(decorated.title).toBe('Front Bumper Cover');
  });

  it('does not mark an unverified yard', () => {
    const decorated = withSellerBadge(listing, {
      sellerId: 'y',
      borderScanCount: 3,
      trustScore: 530,
    });
    expect(decorated.sellerVerified).toBe(false);
    expect(decorated.sellerBadge).toBe('NEW_YARD');
  });
});
