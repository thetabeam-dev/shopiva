"use client";

/**
 * Home Account Menu Component
 *
 * Renders an Explore link for everyone, plus (once the visitor has a valid
 * session) the customer Activities dropdown (Orders / Returns / Disputes) and a
 * separate Wallet link in the homepage header.
 *
 * @module components/home/HomeAccountMenu
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { IoCartOutline, IoCompassOutline, IoWalletOutline } from "react-icons/io5";
import AccountMenu from "../customers/AccountMenu";
import { getCookie } from "../../reusables/verifyAuth";

const AUTH_URL = "/api/user/authorization";

/** @returns {JSX.Element | null} List item for the header nav `<ul>` */
export default function HomeAccountMenu() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const headers = { "Content-Type": "application/json" };
    const token = getCookie("customer_secret");
    if (token) headers.Authorization = `Bearer ${token}`;

    fetch(AUTH_URL, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ role: "customer" }),
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!cancelled) setSignedIn(Boolean(response.ok && payload.bool));
      })
      .catch(() => {
        if (!cancelled) setSignedIn(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <li className="home-account-item">
        <Link href="/explore" className="home-account__trigger home-account__trigger--link" aria-label="Explore shops">
          <IoCompassOutline size={20} />
          <small>Explore</small>
        </Link>
      </li>
      {signedIn ? (
        <>
          <li className="home-account-item">
            <AccountMenu classPrefix="home-account" />
          </li>
          <li className="home-account-item">
            <Link href="/cart" className="home-account__trigger home-account__trigger--link" aria-label="Vendor carts">
              <IoCartOutline size={20} />
              <small>Cart</small>
            </Link>
          </li>
          <li className="home-account-item">
            <Link href="/wallet" className="home-account__trigger home-account__trigger--link" aria-label="Wallet">
              <IoWalletOutline size={20} />
              <small>Wallet</small>
            </Link>
          </li>
        </>
      ) : null}
    </>
  );
}
