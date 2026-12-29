export const US_ADDRESS = {
  streetAddress: '1600 Amphitheatre Parkway',
  city: 'Mountain View',
  state: 'CA',
  country: 'United States',
  zipCode: '94043',
};

// Số thẻ thử nghiệm công khai, không phải thẻ thật.
export const CARDS = {
  visa: '4432-8015-6152-0454',
  mastercard: '5555-5555-5555-4444',
  amex: '3782-822463-10005',
  invalidChecksum: '4432-8015-6152-0455',
};

export const FUTURE_EXPIRY = { year: new Date().getUTCFullYear() + 3, month: 1 };
