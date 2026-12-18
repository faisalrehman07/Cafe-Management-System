import assert from 'assert';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { db, closeDb } from '../src/db/client.js';
import { env } from '../src/config/env.js';
import { getIstDateString } from '../src/utils/time.js';

// Run tests against an isolated temporary PGlite directory so dev data is untouched
const testDbDir = path.resolve(process.cwd(), 'data/test_pgdata');
if (!env.DATABASE_URL) {
  fs.rmSync(testDbDir, { recursive: true, force: true });
  (env as any).PGLITE_DATA_DIR = testDbDir;
}

class TestClient {
  baseUrl: string;
  cookie = '';

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async req<T = any>(method: string, urlPath: string, body?: unknown): Promise<{ status: number; data: T; raw: Buffer }> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers['Cookie'] = this.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const resp = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const setCookie = resp.headers.get('set-cookie');
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }

    const buf = Buffer.from(await resp.arrayBuffer());
    let data: any = null;
    try {
      data = JSON.parse(buf.toString('utf8'));
    } catch {
      data = buf;
    }
    return { status: resp.status, data, raw: buf };
  }
}

async function runTests() {
  await runMigrations();
  await runSeed();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const owner = new TestClient(baseUrl);
  const anon = new TestClient(baseUrl);
  const kitchen = new TestClient(baseUrl);

  const today = getIstDateString();
  const tomorrow = getIstDateString(new Date(Date.now() + 86400000));
  const dayAfter = getIstDateString(new Date(Date.now() + 2 * 86400000));

  try {
    console.log('1. Testing Health & Owner Auth...');
    const health = await anon.req('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.currency, 'INR');

    const loginRes = await owner.req('POST', '/api/auth/login', {
      email: env.SEED_OWNER_EMAIL,
      password: env.SEED_OWNER_PASSWORD
    });
    assert.strictEqual(loginRes.status, 200, 'Owner login should succeed');

    // Create a kitchen_staff user to test RBAC
    const staffOverview = await owner.req('GET', '/api/staff/overview');
    const kitchenRole = staffOverview.data.roles.find((r: any) => r.slug === 'kitchen_staff');
    assert(kitchenRole, 'kitchen_staff role must exist');
    const kUser = await owner.req('POST', '/api/staff/users', {
      fullName: 'Chef Arjun',
      email: 'chef@tasteofrebellions.in',
      password: 'Password@123',
      roleIds: [kitchenRole.id]
    });
    assert.strictEqual(kUser.status, 201);
    const kLogin = await kitchen.req('POST', '/api/auth/login', {
      email: 'chef@tasteofrebellions.in',
      password: 'Password@123'
    });
    assert.strictEqual(kLogin.status, 200);

    // RBAC check: kitchen_staff cannot access finance daily report
    const forbiddenFin = await kitchen.req('GET', `/api/finance/daily?date=${today}`);
    assert.strictEqual(forbiddenFin.status, 403, 'Kitchen staff must be denied finance access');

    console.log('2. Testing Menu Verification Gate & Part 25 Seeding...');
    const pubMenuAfter = await anon.req('GET', '/api/public/menu');
    const vegBurger = pubMenuAfter.data.items.find((i: any) => i.name === 'Veg Burger');
    const coldCoffee = pubMenuAfter.data.items.find((i: any) => i.name === 'Cold Coffee');
    const frenchFries = pubMenuAfter.data.items.find((i: any) => i.name === 'French Fries');
    assert(vegBurger && vegBurger.base_price === 100, 'Veg Burger price must be ₹100');
    assert(coldCoffee && coldCoffee.base_price === 90, 'Cold Coffee price must be ₹90');
    assert(frenchFries && frenchFries.base_price === 90, 'French Fries price must be ₹90');

    // Create an unverified draft item and confirm it does NOT leak to public menu until verified
    const draftItemRes = await owner.req('POST', '/api/menu/items', {
      categoryId: pubMenuAfter.data.categories[0].id,
      name: 'Secret Unverified Draft Item',
      basePrice: 199,
      verificationStatus: 'draft_imported'
    });
    assert.strictEqual(draftItemRes.status, 201);
    const pubMenuCheck = await anon.req('GET', '/api/public/menu');
    assert(
      !pubMenuCheck.data.items.some((i: any) => i.id === draftItemRes.data.item.id),
      'Unverified draft items must not leak to customer menu'
    );
    await owner.req('PATCH', `/api/menu/items/${draftItemRes.data.item.id}`, { isArchived: true });

    console.log('3. Testing QR Ordering, Table Isolation, Multi-Round, KDS & Cancellation Rules...');
    const posOv = await owner.req('GET', '/api/pos/overview');
    const table1 = posOv.data.tables.find((t: any) => t.table_number === 'T1');
    const table2 = posOv.data.tables.find((t: any) => t.table_number === 'T2');
    assert(table1?.qr_token && table2?.qr_token);

    // Invalid QR fails
    const badQr = await anon.req('GET', '/api/qr/table/tor_invalid_fake_token');
    assert.strictEqual(badQr.status, 404);

    // Table 1 QR resolves Table 1
    const t1Load = await anon.req('GET', `/api/qr/table/${table1.qr_token}?scan=1`);
    assert.strictEqual(t1Load.status, 200);
    assert.strictEqual(t1Load.data.table.tableNumber, 'T1');

    // Pre-submission estimate
    const est = await anon.req('POST', `/api/qr/table/${table1.qr_token}/estimate`, {
      items: [
        { menuItemId: vegBurger.id, quantity: 1 },
        { menuItemId: coldCoffee.id, quantity: 1 }
      ]
    });
    assert.strictEqual(est.status, 200);
    assert.strictEqual(est.data.isEstimate, true);
    assert.strictEqual(est.data.subtotal, 190);

    // Idempotent Round 1 order submission
    const idempKey = 'test_round_1_idemp_001';
    const r1 = await anon.req('POST', `/api/qr/table/${table1.qr_token}/orders`, {
      customerName: 'Rohan Sharma',
      customerPhone: '9876543210',
      idempotencyKey: idempKey,
      items: [
        { menuItemId: vegBurger.id, quantity: 1 },
        { menuItemId: coldCoffee.id, quantity: 1 }
      ]
    });
    assert.strictEqual(r1.status, 201);
    assert.strictEqual(r1.data.order.round_number, 1);

    const r1Dup = await anon.req('POST', `/api/qr/table/${table1.qr_token}/orders`, {
      customerName: 'Rohan Sharma',
      customerPhone: '9876543210',
      idempotencyKey: idempKey,
      items: [
        { menuItemId: vegBurger.id, quantity: 1 },
        { menuItemId: coldCoffee.id, quantity: 1 }
      ]
    });
    assert.strictEqual(r1Dup.status, 200);
    assert.strictEqual(r1Dup.data.deduplicated, true);

    // Shared table ordering: second guest at Table 1 adds Round 2 (+ ADD MORE ITEMS)
    const r2 = await anon.req('POST', `/api/qr/table/${table1.qr_token}/orders`, {
      customerName: 'Priya Nair',
      customerPhone: '9876543211',
      idempotencyKey: 'test_round_2_idemp_002',
      items: [{ menuItemId: frenchFries.id, quantity: 2 }]
    });
    assert.strictEqual(r2.status, 201);
    assert.strictEqual(r2.data.order.round_number, 2);
    assert.strictEqual(r2.data.bill.orders.length, 2, 'Both rounds remain in same active session');
    assert.strictEqual(r2.data.bill.summary.subtotal, 370, 'Running bill sums 190 + 180 = ₹370');

    // Table isolation: Table 2 cannot cancel Table 1's item
    const burgerItemId = r1.data.bill.items.find((i: any) => i.item_name_snapshot === 'Veg Burger').id;
    const crossCancel = await anon.req('POST', `/api/qr/table/${table2.qr_token}/items/${burgerItemId}/cancel`, {});
    assert.strictEqual(crossCancel.status, 403, 'Cross-table item access must be denied');

    // KDS receives station-routed tickets & marks Veg Burger preparing
    const kdsTickets = await kitchen.req('GET', '/api/pos/kds/tickets?station=kitchen');
    assert.strictEqual(kdsTickets.status, 200);
    assert(kdsTickets.data.tickets.length >= 1);

    const prepRes = await kitchen.req('PATCH', `/api/pos/kds/items/${burgerItemId}/status`, { status: 'preparing' });
    assert.strictEqual(prepRes.status, 200);

    // Preparing item cannot be cancelled directly & returns exact required message
    const prepCancel = await anon.req('POST', `/api/qr/table/${table1.qr_token}/items/${burgerItemId}/cancel`, {});
    assert.strictEqual(prepCancel.status, 409);
    assert.strictEqual(
      prepCancel.data.error,
      'This item is already being prepared and cannot be cancelled directly. Please contact our staff for assistance.'
    );

    // Customer submits cancellation request -> Counter approves it -> running bill updates
    const friesItemId = r2.data.bill.items.find((i: any) => i.item_name_snapshot === 'French Fries').id;
    const cancelReqRes = await anon.req('POST', `/api/qr/table/${table1.qr_token}/items/${friesItemId}/cancel-request`, {
      reason: 'Ordered extra by mistake',
      customerName: 'Priya Nair'
    });
    assert.strictEqual(cancelReqRes.status, 201);

    const approveCancel = await owner.req('POST', `/api/pos/cancellations/${cancelReqRes.data.request.id}/review`, {
      decision: 'approved',
      reviewNote: 'Approved before frying'
    });
    assert.strictEqual(approveCancel.status, 200);

    // Finalize invoice, pay, verify historical price immutability, and verify closed session rejects new QR order
    const sessionId = r1.data.bill.session.id;
    const finInv = await owner.req('POST', `/api/pos/sessions/${sessionId}/finalize`, {});
    assert.strictEqual(finInv.status, 200);
    assert.strictEqual(Number(finInv.data.invoice.net_total), 190);

    // Change Veg Burger price to ₹150 -> historical invoice stays ₹190
    await owner.req('PATCH', `/api/menu/items/${vegBurger.id}`, { basePrice: 150 });
    const invList = await owner.req('GET', '/api/finance/invoices');
    const savedInv = invList.data.invoices.find((i: any) => i.id === finInv.data.invoice.id);
    assert.strictEqual(Number(savedInv.net_total), 190, 'Menu price edits must never alter historical invoices');

    // Finalized session rejects further QR orders even before payment/closing
    const finalizedBlocked = await anon.req('POST', `/api/qr/table/${table1.qr_token}/orders`, {
      customerName: 'Rohan Sharma',
      customerPhone: '9876543210',
      items: [{ menuItemId: coldCoffee.id, quantity: 1 }]
    });
    assert.strictEqual(finalizedBlocked.status, 409, 'Finalized session must block unauthorized further orders');

    // Pay cafe invoice (closes session)
    const payCafe = await owner.req('POST', `/api/pos/sessions/${sessionId}/pay`, {
      amount: 190,
      paymentMethod: 'upi',
      referenceNumber: 'UPI-TEST-101'
    });
    assert.strictEqual(payCafe.status, 201);

    // Closed session rejects further QR orders referencing that closed session
    const blockedOrder = await anon.req('POST', `/api/qr/table/${table1.qr_token}/orders`, {
      diningSessionId: sessionId,
      customerName: 'Rohan Sharma',
      customerPhone: '9876543210',
      items: [{ menuItemId: coldCoffee.id, quantity: 1 }]
    });
    assert.strictEqual(blockedOrder.status, 409, 'Closed session must block unauthorized further orders');

    console.log('4. Testing Turf Booking Conflict Prevention & Payments...');
    const fieldsRes = await anon.req('GET', '/api/turf/fields');
    const turfId = fieldsRes.data.fields[0].id;
    const turfBook1 = await anon.req('POST', '/api/turf/bookings', {
      turfFieldId: turfId,
      sportType: 'football',
      bookingDate: tomorrow,
      startTime: '18:00',
      durationMinutes: 60,
      customerName: 'Vikram Singh',
      customerPhone: '9988776655',
      mode: 'confirm'
    });
    assert.strictEqual(turfBook1.status, 201);

    // Overlapping slot rejected
    const turfConflict = await anon.req('POST', '/api/turf/bookings', {
      turfFieldId: turfId,
      sportType: 'cricket',
      bookingDate: tomorrow,
      startTime: '18:00',
      durationMinutes: 60,
      customerName: 'Another Player',
      customerPhone: '9988776656',
      mode: 'confirm'
    });
    assert.strictEqual(turfConflict.status, 409, 'Overlapping turf booking must be rejected');

    // Partial advance payment recorded
    const turfPay = await owner.req('POST', `/api/turf/admin/bookings/${turfBook1.data.booking.id}/pay`, {
      amount: 500,
      paymentMethod: 'cash',
      paymentType: 'advance'
    });
    assert.strictEqual(turfPay.status, 201);

    console.log('5. Testing RC Racing Availability, Maintenance Blocking & Conflict Prevention...');
    const rcCat = await anon.req('GET', `/api/rc/catalog?date=${tomorrow}&startTime=16:00&durationMinutes=30`);
    const trackId = rcCat.data.tracks[0].id;
    const car1 = rcCat.data.cars[0];
    const car2 = rcCat.data.cars[1];

    // Put car2 in maintenance -> booking car2 must fail
    await owner.req('PATCH', `/api/rc/admin/cars/${car2.id}`, { status: 'maintenance' });
    const rcMaintFail = await anon.req('POST', '/api/rc/bookings', {
      rcTrackId: trackId,
      carIds: [car2.id],
      bookingDate: tomorrow,
      startTime: '16:00',
      durationMinutes: 30,
      participantsCount: 1,
      customerName: 'Karan Mehta',
      customerPhone: '9123456789'
    });
    assert.strictEqual(rcMaintFail.status, 409);

    // Book car1 -> conflict on same car1 rejected
    const rcBook1 = await anon.req('POST', '/api/rc/bookings', {
      rcTrackId: trackId,
      carIds: [car1.id],
      bookingDate: tomorrow,
      startTime: '16:00',
      durationMinutes: 30,
      participantsCount: 1,
      customerName: 'Karan Mehta',
      customerPhone: '9123456789'
    });
    assert.strictEqual(rcBook1.status, 201);

    const rcConflict = await anon.req('POST', '/api/rc/bookings', {
      rcTrackId: trackId,
      carIds: [car1.id],
      bookingDate: tomorrow,
      startTime: '16:00',
      durationMinutes: 30,
      participantsCount: 1,
      customerName: 'Neha Kapoor',
      customerPhone: '9123456780'
    });
    assert.strictEqual(rcConflict.status, 409, 'Conflicting RC car booking must be rejected');

    await owner.req('POST', `/api/rc/admin/bookings/${rcBook1.data.booking.id}/pay`, {
      amount: Number(rcBook1.data.booking.net_amount),
      paymentMethod: 'card',
      paymentType: 'full'
    });

    console.log('6. Testing Event Quotation & Shared Multi-Resource Conflict Prevention...');
    const evInq = await anon.req('POST', '/api/events/inquiries', {
      scopeType: 'turf_plus_cafe',
      occasion: 'Birthday Celebration',
      eventDate: dayAfter,
      startTime: '19:00',
      endTime: '22:00',
      guestCount: 35,
      customerName: 'Ananya Rao',
      customerPhone: '9811223344'
    });
    assert.strictEqual(evInq.status, 201);

    await owner.req('PATCH', `/api/events/admin/bookings/${evInq.data.booking.id}/quote`, {
      quotedAmount: 8500,
      additionalCharges: 1500,
      discountAmount: 0,
      depositRequired: 3000
    });
    const evConf = await owner.req('POST', `/api/events/admin/bookings/${evInq.data.booking.id}/confirm`, {});
    assert.strictEqual(evConf.status, 200);

    // Now booking turf during dayAfter 20:00 must be rejected because event reserved turf + cafe!
    const turfBlockedByEvent = await anon.req('POST', '/api/turf/bookings', {
      turfFieldId: turfId,
      sportType: 'football',
      bookingDate: dayAfter,
      startTime: '20:00',
      durationMinutes: 60,
      customerName: 'Blocked User',
      customerPhone: '9000000001',
      mode: 'confirm'
    });
    assert.strictEqual(turfBlockedByEvent.status, 409, 'Event reserving turf+cafe must block turf during event window');

    await owner.req('POST', `/api/events/admin/bookings/${evInq.data.booking.id}/pay`, {
      amount: 3000,
      paymentMethod: 'bank_transfer',
      paymentType: 'advance'
    });

    console.log('7. Testing Finance Ledger, Backdated Expenses, Cash Closing & PDF/Excel Exports...');
    const expCats = await owner.req('GET', '/api/finance/expense-categories');
    const ingCat = expCats.data.categories[0];

    // Add today's cash expense + backdated expense
    const exp1 = await owner.req('POST', '/api/finance/expenses', {
      title: 'Fresh Dairy & Buns',
      amount: 250,
      categoryId: ingCat.id,
      businessSection: 'cafe',
      expenseDate: today,
      paymentMethod: 'cash'
    });
    assert.strictEqual(exp1.status, 201);

    const yesterday = getIstDateString(new Date(Date.now() - 86400000));
    const expBack = await owner.req('POST', '/api/finance/expenses', {
      title: 'Turf Floodlight Bulb',
      amount: 400,
      categoryId: ingCat.id,
      businessSection: 'turf',
      expenseDate: yesterday,
      paymentMethod: 'upi'
    });
    assert.strictEqual(expBack.status, 201);

    const dailyToday = await owner.req('GET', `/api/finance/daily?date=${today}`);
    assert.strictEqual(dailyToday.status, 200);
    assert.strictEqual(dailyToday.data.sectionRevenue.cafe, 190);
    assert.strictEqual(dailyToday.data.sectionRevenue.turf, 500);
    assert.strictEqual(dailyToday.data.sectionRevenue.events, 3000);
    assert.strictEqual(dailyToday.data.totalExpenses, 250, 'Backdated yesterday expense must NOT appear in today report');

    const dailyYest = await owner.req('GET', `/api/finance/daily?date=${yesterday}`);
    assert.strictEqual(dailyYest.data.totalExpenses, 400, 'Backdated expense must appear on its exact expense_date');

    // Daily Cash Closing
    const closing = await owner.req('POST', '/api/finance/closing', {
      closingDate: today,
      openingCash: 1000,
      actualCountedCash: 1250,
      notes: 'All tallied'
    });
    assert.strictEqual(closing.status, 201);
    assert.strictEqual(Number(closing.data.closing.expected_closing_cash), 1250, '1000 + 500 cash - 250 cash expense = 1250');
    assert.strictEqual(Number(closing.data.closing.cash_variance), 0);

    // PDF & Excel exports return valid binary buffers
    const invPdf = await owner.req('GET', `/api/finance/invoices/${finInv.data.invoice.id}/pdf`);
    assert.strictEqual(invPdf.status, 200);
    assert(invPdf.raw.subarray(0, 5).toString('ascii') === '%PDF-', 'Invoice export must be valid PDF');

    const dailyPdf = await owner.req('GET', `/api/finance/export/daily-pdf?date=${today}`);
    assert.strictEqual(dailyPdf.status, 200);
    assert(dailyPdf.raw.subarray(0, 5).toString('ascii') === '%PDF-', 'Daily report must be valid PDF');

    const yr = Number(today.slice(0, 4));
    const mo = Number(today.slice(5, 7));
    const monthlyXlsx = await owner.req('GET', `/api/finance/export/monthly-excel?year=${yr}&month=${mo}`);
    assert.strictEqual(monthlyXlsx.status, 200);
    assert(monthlyXlsx.raw.subarray(0, 2).toString('ascii') === 'PK', 'Monthly Excel must be valid .xlsx ZIP stream');

    console.log('\nALL END-TO-END TESTS PASSED SUCCESSFULLY!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDb();
    if (!env.DATABASE_URL) {
      fs.rmSync(testDbDir, { recursive: true, force: true });
    }
  }
}

runTests().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
