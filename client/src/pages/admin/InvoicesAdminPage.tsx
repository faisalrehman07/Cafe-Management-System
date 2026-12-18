import React, { useEffect, useState } from 'react';
import { Download, Receipt, RotateCcw } from 'lucide-react';
import { api, formatInr } from '../../lib/api';

export default function InvoicesAdminPage() {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);

  const load = async () => {
    const [inv, pay] = await Promise.all([
      api.get<{ invoices: any[] }>('/api/finance/invoices'),
      api.get<{ payments: any[] }>('/api/finance/payments')
    ]);
    setInvoices(inv.invoices);
    setPayments(pay.payments);
  };

  useEffect(() => {
    load();
  }, []);

  const handleRefund = async (p: any) => {
    const amt = Number(window.prompt(`Refund amount for ${p.payment_ref} (max ${p.amount}):`, String(p.amount)));
    if (!amt) return;
    const reason = window.prompt('Refund reason:');
    if (!reason) return;
    await api.post('/api/finance/refunds', {
      paymentId: p.id,
      amount: amt,
      refundMethod: p.payment_method,
      reason
    });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <Receipt className="h-7 w-7 text-gold-400" /> Invoices, Payments & Refunds
        </h1>
        <p className="text-xs text-cream-300/70">Immutable historical invoices and payment/refund audit records</p>
      </div>

      <div className="surface-card p-5 space-y-3 overflow-x-auto">
        <h2 className="font-semibold text-cream-50">Finalized Invoices</h2>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-cream-300/70">
            <tr>
              <th className="py-2 pr-3">Invoice #</th>
              <th className="py-2 pr-3">Date</th>
              <th className="py-2 pr-3">Customer</th>
              <th className="py-2 pr-3">Total / Paid / Due</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">PDF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td className="py-2 pr-3 font-semibold text-gold-400">{inv.invoice_number}</td>
                <td className="py-2 pr-3">{String(inv.issued_date).slice(0, 10)}</td>
                <td className="py-2 pr-3">{inv.customer_name_snapshot || 'Guest'}</td>
                <td className="py-2 pr-3">
                  {formatInr(inv.net_total)} / {formatInr(inv.paid_amount)} / {formatInr(inv.outstanding_amount)}
                </td>
                <td className="py-2 pr-3 uppercase">{inv.payment_status}</td>
                <td className="py-2">
                  <button
                    onClick={() => api.downloadFile(`/api/finance/invoices/${inv.id}/pdf`, `${inv.invoice_number}.pdf`)}
                    className="btn-dark !py-1 !px-2 text-[11px]"
                  >
                    <Download className="h-3 w-3" /> PDF
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="surface-card p-5 space-y-3 overflow-x-auto">
        <h2 className="font-semibold text-cream-50">Payment Records & Refunds</h2>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-cream-300/70">
            <tr>
              <th className="py-2 pr-3">Payment Ref</th>
              <th className="py-2 pr-3">Section</th>
              <th className="py-2 pr-3">Method / Type</th>
              <th className="py-2 pr-3">Amount</th>
              <th className="py-2 pr-3">Date</th>
              <th className="py-2">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="py-2 pr-3 font-semibold text-gold-400">{p.payment_ref}</td>
                <td className="py-2 pr-3 uppercase">{p.business_section}</td>
                <td className="py-2 pr-3 uppercase">{p.payment_method} ({p.payment_type})</td>
                <td className="py-2 pr-3 font-bold">{formatInr(p.amount)}</td>
                <td className="py-2 pr-3">{String(p.payment_date).slice(0, 10)}</td>
                <td className="py-2">
                  <button onClick={() => handleRefund(p)} className="btn-dark !py-1 !px-2 text-[11px] text-amber-300">
                    <RotateCcw className="h-3 w-3" /> Issue Refund
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
