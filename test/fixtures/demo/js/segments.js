'use strict';

// Segments of the customers by what they spent. Run by @runnerty/executor-js in CUSTOMER_SEGMENTS with the rows
// that MySQL returned in the previous step (as data, in `parameters`).

function segment(rows) {
  const customers = typeof rows === 'string' ? JSON.parse(rows) : rows;
  if (!Array.isArray(customers)) throw new Error('segment expects the list of customers');
  return customers.map(customer => {
    const spent = Number(customer.spent);
    const segment = spent >= 1500 ? 'gold' : spent >= 300 ? 'silver' : spent > 0 ? 'bronze' : 'inactive';
    return {
      id: customer.id,
      name: customer.name,
      country: customer.country,
      orders: Number(customer.orders),
      spent: spent.toFixed(2),
      segment
    };
  });
}

module.exports.segment = segment;
