"use client";

import { useSearchParams } from "next/navigation";
import { IoCheckmark } from "react-icons/io5";
import CustomerHeader from "@/components/customers/Header";
import "../styles/xxl.css";
import "../styles/s.css";

function money(value) {
  const amount = Number(value);
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function CheckoutSuccessPage() {
  const searchParams = useSearchParams();
  const reference = searchParams.get("reference") || "";
  const product = searchParams.get("product") || "Your order";
  const amount = searchParams.get("amount");
  const fromWhatsApp = searchParams.get("src") === "wa";
  const paidOn = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).toUpperCase();

  return (
    <div className={`co-shell${fromWhatsApp ? " co-shell--whatsapp" : ""}`}>
      {fromWhatsApp ? null : (
        <div className="buyer-head">
          <CustomerHeader />
        </div>
      )}
      <div className="co-page co-success">
        <div className="co-success__mark" aria-hidden="true">
          <IoCheckmark size={28} />
        </div>
        <h1 id="co-success-title">Payment confirmed</h1>
        <p className="co-success__lead">
          Thank you for your payment.
          <br />
          Your payment has been processed successfully.
        </p>
        <article className="co-success__receipt" aria-labelledby="co-success-title">
          <div className="co-success__paid">
            <span>You have paid</span>
            <strong>{money(amount)}</strong>
            <small>{product}</small>
            {reference ? <small>REFERENCE: {reference}</small> : null}
          </div>
          <div className="co-success__foot">
            <span>{paidOn}</span>
            <p>We sent a confirmation to your email. The seller can start processing {product}.</p>
          </div>
        </article>
        <a className="co-success__back" href="https://wa.me/2348058704246">
          Return to WhatsApp →
        </a>
      </div>
    </div>
  );
}
