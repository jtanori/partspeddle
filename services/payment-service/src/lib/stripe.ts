import Stripe from 'stripe';

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2024-06-20',
});

// Prohibited HTS Codes
export const PROHIBITED_HTS = ['8421.39', '8708.95'];

export const calculateFees = (amount: number, feePercent: number) => {
  const platformFee = Math.round(amount * (feePercent / 100));
  return platformFee;
};
