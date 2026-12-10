'use strict';

// Risk score of one order (0-100) and what to do with it. Run by @runnerty/executor-js once per row of the
// for_each of ORDERS_PIPELINE: the row arrives as data in `parameters`, never written into code.

const HIGH_RISK_COUNTRIES = ['NG', 'BR'];

function score(order) {
  const amount = Number(order.amount);
  const quantity = Number(order.quantity);
  const maxAutoAmount = Number(order.max_auto_amount);
  if (!Number.isFinite(amount) || !Number.isFinite(quantity)) {
    throw new Error(`order ${order.id}: amount and quantity must be numbers`);
  }

  const reasons = [];
  let points = 0;
  if (amount > maxAutoAmount) {
    points += 40;
    reasons.push(`amount over ${maxAutoAmount}`);
  }
  if (quantity >= 5) {
    points += 20;
    reasons.push('5 units or more');
  }
  if (order.shipping_country !== order.customer_country) {
    points += 15;
    reasons.push('ships to another country');
  }
  if (HIGH_RISK_COUNTRIES.includes(order.shipping_country)) {
    points += 30;
    reasons.push(`ships to ${order.shipping_country}`);
  }
  const customerDays = (Date.now() - new Date(order.customer_since).getTime()) / 86400000;
  if (customerDays < 30) {
    points += 15;
    reasons.push('new customer');
  }

  const riskScore = Math.min(points, 100);
  const decision = riskScore >= 70 ? 'rejected' : riskScore >= 40 ? 'review' : 'approved';
  return {
    order_id: Number(order.id),
    score: riskScore,
    decision,
    reasons: reasons.join(', ') || 'none'
  };
}

module.exports.score = score;
