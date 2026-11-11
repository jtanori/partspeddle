// Shared domain types used across services and frontend

export type UserRole = 'buyer' | 'seller' | 'admin';
export type UserCountry = 'US' | 'CA' | 'MX';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  country: UserCountry;
  verified: boolean;
  createdAt: string;
}

export type ListingStatus = 'draft' | 'active' | 'reserved' | 'sold' | 'removed';
export type PartCondition = 'oem_used' | 'oem_refurbished' | 'new_old_stock' | 'core_only';

export interface Listing {
  id: string;
  sellerId: string;
  partNumber?: string;
  category: string;
  condition: PartCondition;
  priceUsd: number;
  mileageKm?: number;
  compatibleVehicles: string[];
  photos: string[];
  status: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus =
  | 'pending'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'in_transit'
  | 'customs'
  | 'delivered'
  | 'inspecting'
  | 'completed'
  | 'disputed'
  | 'refunded';

export interface Order {
  id: string;
  buyerId: string;
  sellerId: string;
  listingId: string;
  status: OrderStatus;
  totalUsd: number;
  platformFeeUsd: number;
  shippingUsd: number;
  escrowReleaseAt?: string;
  createdAt: string;
}
