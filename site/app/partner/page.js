"use client";

import React from "react";
import Link from "next/link";
import LegalPageShell from "../../components/legal/LegalPageShell";

export default function PartnerPage() {
  return (
    <LegalPageShell
      title="Partner With DeeDyte"
      subtitle="Sell to buyers across Nigeria with escrow-backed payouts and built-in chat."
    >
      <article className="legal-page__article">
        <p className="legal-page__meta">
          DeeDyte helps vendors reach shoppers who want a safer way to buy.
          Open your shop, list products, talk to customers in-app, and get paid
          through protected transactions.
        </p>

        <h2>Why sell on DeeDyte</h2>
        <ul>
          <li>Reach buyers looking for local products and everyday essentials</li>
          <li>Chat with customers before and after they order</li>
          <li>Escrow payment protection for clearer handoffs and fewer chargeback surprises</li>
          <li>Dispute tools when an order needs review</li>
          <li>Manage inventory, orders, and payouts from the vendor tools</li>
        </ul>

        <h2>Get started</h2>
        <ul>
          <li>
            <Link href="/auth/signup?role=entrepreneur">Create a vendor account</Link>
          </li>
          <li>
            <Link href="/auth/login?role=entrepreneur">Sign in to your shop</Link>
          </li>
          <li>
            <Link href="/pricing">See vendor pricing</Link>
          </li>
          <li>
            <Link href="/how-it-works">See how DeeDyte works</Link>
          </li>
        </ul>
      </article>
    </LegalPageShell>
  );
}
