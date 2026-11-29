'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

function makeOrder(overrides) {
  return Object.assign({
    id: 42,
    date: '29/11/2026',
    customer: 'In-memory customer',
    paymentMode: 'cash',
    status: 'completed',
    coupon: '',
    items: [{
      id: 1,
      name: 'Rice',
      sku: 'RICE-1',
      hsn: '1006',
      price: 100,
      qty: 1
    }]
  }, overrides || {});
}

test('invoice uses the same HSN slab and totals as order pricing when gstRate is absent', function () {
  const order = makeOrder();
  const billed = pricing.computeTotals(order.items, order.coupon);
  Object.assign(order, billed);

  const printed = invoice.computeInvoiceFigures(order);

  assert.deepEqual({ subtotal: billed.subtotal, tax: billed.tax, cgst: billed.cgst, sgst: billed.sgst, total: billed.total }, {
    subtotal: 100, tax: 5, cgst: 2.5, sgst: 2.5, total: 105
  });
  assert.deepEqual({ subtotal: printed.subtotal, tax: printed.tax, cgst: printed.cgst, sgst: printed.sgst, total: printed.total }, {
    subtotal: 100, tax: 5, cgst: 2.5, sgst: 2.5, total: 105
  });
  assert.equal(printed.rows[0].gstPercent, 5);
  assert.equal(printed.rows[0].lineTax, 5);
});

test('invoice uses the billed coupon discount and post-discount GST calculation', function () {
  const order = makeOrder({ coupon: 'WELCOME' });
  const billed = pricing.computeTotals(order.items, order.coupon);
  Object.assign(order, billed);

  const printed = invoice.computeInvoiceFigures(order);

  assert.deepEqual({ discount: billed.discount, tax: billed.tax, total: billed.total }, {
    discount: 5, tax: 4.75, total: 99.75
  });
  assert.deepEqual({ discount: printed.discount, tax: printed.tax, total: printed.total }, {
    discount: 5, tax: 4.75, total: 99.75
  });
  assert.equal(printed.rows[0].lineTax, 4.75);
});

test('CURRENT BEHAVIOUR: an explicit gstRate is interpreted as a percentage on invoice lines', function () {
  const order = makeOrder({
    items: [{ id: 2, name: 'Butter', sku: 'BUTTER-1', hsn: '0405', gstRate: 12, price: 100, qty: 1 }]
  });

  const billed = pricing.computeTotals(order.items, '');
  const printed = invoice.computeInvoiceFigures(order);

  assert.equal(billed.tax, 12);
  assert.equal(printed.tax, 12);
  assert.equal(printed.rows[0].gstPercent, 12);
});

test('reconciliation reports matching invoice and ledger totals for an in-memory order', function () {
  const order = makeOrder();
  const billed = pricing.computeTotals(order.items, '');
  Object.assign(order, billed);

  const reconciliation = reports.getGstReconciliation({ orders: [order] });

  assert.equal(reconciliation.totalChecked, 1);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.totalDelta, 0);
  assert.equal(reconciliation.rows[0].ledgerTax, 5);
  assert.equal(reconciliation.rows[0].invoiceTax, 5);
  assert.equal(reconciliation.rows[0].ledgerTotal, 105);
  assert.equal(reconciliation.rows[0].invoiceTotal, 105);
  assert.equal(reconciliation.rows[0].delta, 0);
  assert.equal(reconciliation.rows[0].matched, true);
});

test('rendered invoice shows billed total and GST and omits the mismatch warning when figures agree', function () {
  const order = makeOrder({ subtotal: 100, discount: 0, tax: 5, total: 105 });

  const html = invoice.render(order);

  assert.ok(html.includes('Invoice Total</td><td class="r">' + '\u20B9' + '105.00'));
  assert.ok(html.includes('<td class="r">5%</td><td class="r">' + '\u20B9' + '5.00</td>'));
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});
