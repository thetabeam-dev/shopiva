"use client";

import React from "react";
import LegalPageShell from "../../components/legal/LegalPageShell";
import { APP_STORE_URL, PLAY_STORE_URL } from "../../lib/siteNavigation";

export default function DownloadPage() {
  return (
    <LegalPageShell
      title="Download DeeDyte"
      subtitle="Shop and sell with escrow protection on Android and iOS."
    >
      <article className="legal-page__article">
        <p className="legal-page__meta">
          DeeDyte is the Nigerian marketplace app for safer buying and selling.
          Download it free on Google Play or the App Store, then explore local
          shops, chat with vendors, and pay with escrow protection.
        </p>

        <h2>Get the app</h2>
        <ul>
          <li>
            <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
              Get DeeDyte on Google Play (Android)
            </a>
          </li>
          <li>
            <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
              Download DeeDyte on the App Store (iOS)
            </a>
          </li>
        </ul>

        <h2>What you can do in the app</h2>
        <ul>
          <li>Discover products from local vendors across Nigeria</li>
          <li>Message sellers before you buy</li>
          <li>Pay with escrow so funds are protected until delivery conditions are met</li>
          <li>Open disputes when something goes wrong</li>
          <li>Run a shop if you sell — list products and manage orders</li>
        </ul>
      </article>
    </LegalPageShell>
  );
}
